"""Balance simulator for Zavod Tarahtelka. Usage: py tools/balance.py [--full] [--check] [--passes] [--econ path]

--passes simulates a player who owns every game pass (x2, OTK, the fourth workshop)."""
import sys, json, os, copy
sys.stdout.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
LIMIT = 3 * 3600.0


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


class State:
    def __init__(self, eco):
        self.slots = [[1, 1]] + [None] * (eco.nslots - 1)  # [tier, droppers] or None
        self.bp = 1  # highest owned tier (blueprints count = bp)
        self.targets = 1
        self.ups = frozenset()

    def clone(self):
        s = State.__new__(State)
        s.slots = [None if x is None else list(x) for x in self.slots]
        s.bp, s.targets, s.ups = self.bp, self.targets, self.ups
        return s


class Eco:
    def __init__(self, d, passes=False):
        self.d = d
        shop = d["shop"]
        # game passes: a global income multiplier, no defects, one more line slot
        self.pass_mult = shop["x2Mult"] * shop["otkMult"] if passes else 1.0
        self.drones = d["drones"]
        self.targets = d["targets"]
        self.upgrades = d["upgrades"]
        self.nslots = d["slots"] + (shop["extraSlots"] if passes else 0)
        self.maxd = d["maxDroppers"]
        self.parts = d["partsPerDrone"]
        self.interval = d["dropperInterval"]
        self.defect = 0.0 if passes else d["defectChance"]
        self.ntiers = len(self.drones)
        self.upby = {u["id"]: u for u in self.upgrades}

    def income(self, s):
        gm, dm, im = self.pass_mult, 1.0, 1.0
        for uid in s.ups:
            u = self.upby[uid]
            gm *= u.get("mult", 1.0)
            dm *= u.get("defectMult", 1.0)
            im *= u.get("intervalMult", 1.0)
        total = 0.0
        for sl in s.slots:
            if sl is None:
                continue
            tier, n = sl
            tm = 1.0
            for t in self.targets[:s.targets]:
                if t["minTier"] <= tier and t["mult"] > tm:
                    tm = t["mult"]
            val = self.drones[tier - 1]["value"] * tm * gm * (1 - self.defect * dm)
            total += n / (self.interval * im * self.parts) * val
        return total

    def maxed(self, s):
        return (s.bp == self.ntiers and s.targets == len(self.targets)
                and len(s.ups) == len(self.upgrades)
                and all(x is not None and x[0] == self.ntiers and x[1] == self.maxd for x in s.slots))

    # step = (kind, label, price, apply(state)) ; apply mutates a state
    def dropper_step(self, s, i):
        sl = s.slots[i]
        if sl is None or sl[1] >= self.maxd:
            return None
        price = self.drones[sl[0] - 1]["droppers"][sl[1] - 1]
        def ap(st, i=i):
            st.slots[i][1] += 1
        return ("dropper", f"Дроппер #{sl[1]+1} слот {i+1} ({self.drones[sl[0]-1]['name']})", price, ap, i)

    def bp_step(self, s):
        if s.bp >= self.ntiers:
            return None
        k = s.bp + 1
        def ap(st):
            st.bp += 1
        return ("blueprint", f"Чертёж: {self.drones[k-1]['name']} (тир {k})", self.drones[k - 1]["blueprint"], ap, None)

    def line_step(self, s, i, k):
        def ap(st, i=i, k=k):
            st.slots[i] = [k, 1]
        verb = "Линия" if s.slots[i] is None else "Перестройка"
        return ("line", f"{verb} слот {i+1}: {self.drones[k-1]['name']} (тир {k})", self.drones[k - 1]["line"], ap, i)

    def target_step(self, s):
        if s.targets >= len(self.targets):
            return None
        t = self.targets[s.targets]
        def ap(st):
            st.targets += 1
        return ("target", f"Мишень: {t['name']} (x{t['mult']})", t["price"], ap, None)

    def upgrade_steps(self, s):
        out = []
        for u in self.upgrades:
            if u["id"] in s.ups or u["unlockBlueprints"] > s.bp:
                continue
            def ap(st, uid=u["id"]):
                st.ups = st.ups | {uid}
            out.append(("upgrade", f"Улучшение: {u['name']}", u["price"], ap, None))
        return out

    def plans(self, s):
        res = []
        # single steps
        singles = []
        for i in range(self.nslots):
            st = self.dropper_step(s, i)
            if st:
                singles.append(st)
        t = self.target_step(s)
        if t:
            singles.append(t)
        singles += self.upgrade_steps(s)
        for st in singles:
            res.append([st])
        # line plans
        for i in range(self.nslots):
            cur = 0 if s.slots[i] is None else s.slots[i][0]
            for k in range(cur + 1, min(s.bp + 1, self.ntiers) + 1):
                if s.slots[i] is not None and k <= cur:
                    continue
                plan = []
                tmp = s.clone()
                if k > tmp.bp:
                    b = self.bp_step(tmp)
                    plan.append(b); b[3](tmp)
                l = self.line_step(tmp, i, k)
                plan.append(l); l[3](tmp)
                for _ in range(self.maxd - 1):
                    dst = self.dropper_step(tmp, i)
                    plan.append(dst); dst[3](tmp)
                res.append(plan)
        return res

    def plan_eval(self, s, plan):
        tmp = s.clone()
        cost = 0.0
        for st in plan:
            cost += st[2]
            st[3](tmp)
        return cost, self.income(tmp) - self.income(s)

    def fallback(self, s):
        """Cheapest remaining required step when no plan has positive gain."""
        cands = []
        for i in range(self.nslots):
            st = self.dropper_step(s, i)
            if st:
                cands.append(st)
            cur = 0 if s.slots[i] is None else s.slots[i][0]
            if cur < self.ntiers and s.bp >= self.ntiers:
                cands.append(self.line_step(s, i, self.ntiers))
        for f in (self.bp_step, self.target_step):
            st = f(s)
            if st:
                cands.append(st)
        cands += self.upgrade_steps(s)
        # bp is needed to unlock upgrades; prefer cheapest
        return min(cands, key=lambda c: c[2]) if cands else None

    def choose(self, s, money):
        inc = self.income(s)
        best = None
        for plan in self.plans(s):
            cost, gain = self.plan_eval(s, plan)
            if gain <= 1e-12:
                continue
            score = max(0.0, (cost - money) / inc) + cost / gain
            if best is None or score < best[0]:
                best = (score, plan)
        if best:
            return best[1][0], best[1]
        fb = self.fallback(s)
        return fb, [fb] if fb else None


def simulate(eco):
    s = State(eco)
    t, money = 0.0, 0.0
    log = []
    while not eco.maxed(s):
        step, plan = eco.choose(s, money)
        if step is None:
            break
        inc = eco.income(s)
        price = step[2]
        wait = max(0.0, (price - money) / inc)
        if t + wait > LIMIT:
            break
        t += wait
        money += wait * inc - price
        if abs(money) < 1e-6:
            money = 0.0
        inc_before = inc
        step[3](s)
        inc_after = eco.income(s)
        log.append({"t": t, "kind": step[0], "label": step[1], "price": price,
                    "inc_before": inc_before, "inc_after": inc_after,
                    "planned_tier": None})
    return s, log, t, eco.maxed(s)


def fmt_t(t):
    t = int(round(t))
    return f"{t//3600}:{(t%3600)//60:02d}:{t%60:02d}" if t >= 3600 else f"{t//60}:{t%60:02d}"


def fmt_n(x):
    if x >= 1e9: return f"{x/1e9:.2f}B"
    if x >= 1e6: return f"{x/1e6:.2f}M"
    if x >= 1e3: return f"{x/1e3:.1f}K"
    return f"{x:.1f}"


def main():
    args = sys.argv[1:]
    full = "--full" in args
    path = os.path.join(HERE, "..", "data", "economy.json")
    if "--econ" in args:
        path = args[args.index("--econ") + 1]
    passes = "--passes" in args
    eco = Eco(load(path), passes)
    s, log, tend, done = simulate(eco)
    n = len(log)
    show = set(range(n)) if full else set(range(min(20, n))) | set(range(max(0, n - 10), n))
    if not full:
        show |= {i for i, e in enumerate(log) if e["kind"] in ("blueprint", "target", "upgrade")}
    print(f"{'#':>3} {'время':>8} {'цена':>9} {'доход/с':>9}  покупка")
    prev = -1
    for i in sorted(show):
        if i - prev > 1:
            print("    ...")
        e = log[i]
        print(f"{i+1:>3} {fmt_t(e['t']):>8} {fmt_n(e['price']):>9} {fmt_n(e['inc_after']):>9}  {e['label']}")
        prev = i
    print("\n=== Итоги ===")
    print(f"Покупок всего: {n}")
    print(f"Первая покупка: {fmt_t(log[0]['t'])} ({log[0]['t']:.1f} c)")
    gaps = [(log[i]["t"] - (log[i-1]["t"] if i else 0), i) for i in range(n)]
    g, gi = max(gaps)
    print(f"Макс. пауза: {fmt_t(g)} перед покупкой #{gi+1} ({log[gi]['label']})")
    for kind, title in (("blueprint", "Чертежи"), ("target", "Мишени"), ("upgrade", "Улучшения")):
        items = [e for e in log if e["kind"] == kind]
        print(f"{title}: " + "; ".join(f"{e['label'].split(': ',1)[1]} @ {fmt_t(e['t'])}" for e in items))
    bps = [e["t"] for e in log if e["kind"] == "blueprint"]
    if len(bps) > 1:
        bg = max(b - a for a, b in zip(bps, bps[1:]))
        print(f"Макс. интервал между чертежами: {fmt_t(bg)}")
    drops = [(i + 1, e) for i, e in enumerate(log) if e["inc_after"] < e["inc_before"] - 1e-9]
    print(f"Падений дохода: {len(drops)}")
    for i, e in drops:
        print(f"  #{i} {fmt_t(e['t'])} {e['label']}: {fmt_n(e['inc_before'])} -> {fmt_n(e['inc_after'])}")
    print(f"Всё куплено: {'да, ' + fmt_t(tend) if done else 'НЕТ (лимит 3 ч), на ' + fmt_t(tend)}")
    print("Итоговые слоты: " + ", ".join(f"{x}" for x in s.slots) + f", доход {fmt_n(eco.income(s))}/с")
    tiers_built = {}
    for e in log:
        if e["kind"] == "line":
            tiers_built[e["label"].split(": ")[1]] = tiers_built.get(e["label"].split(": ")[1], 0) + 1
    reb = [e for e in log if e["label"].startswith("Перестройка")]
    if reb:
        ch = [(e["inc_after"] / e["inc_before"] - 1) * 100 for e in reb]
        print(f"Изменение дохода при перестройке: мин {min(ch):+.1f}%, макс {max(ch):+.1f}% ({len(reb)} перестроек)")
    print(f"Всего заработано до максимума: {fmt_n(sum(e['price'] for e in log))}")
    lt = [e for e in log if e["kind"] == "target"]
    if lt:
        print(f"Доход/с в момент покупки последней мишени ({fmt_t(lt[-1]['t'])}): {fmt_n(lt[-1]['inc_after'])}")
    print("Построено линий: " + "; ".join(f"{k} x{v}" for k, v in tiers_built.items()))
    if "--check" in args and passes:
        # paying must speed the game up, not skip it
        checks = [
            ("с пассами всё куплено не быстрее 20 мин", done and tend >= 20 * 60, fmt_t(tend)),
            ("с пассами доход не падает после покупки", not drops, f"падений: {len(drops)}"),
        ]
        print("\n=== Проверка (все пассы) ===")
        bad = False
        for name, ok, val in checks:
            print(f"{'PASS' if ok else 'FAIL'}  {name}: {val}")
            bad |= not ok
        if bad:
            sys.exit(1)
    elif "--check" in args:
        bpt = [e["t"] for e in log if e["kind"] == "blueprint"]
        checks = [
            ("первая покупка 18-28 с", 18 <= log[0]["t"] <= 28, f"{log[0]['t']:.1f} c"),
            ("пауза между покупками <= 240 с", g <= 240, f"{g:.0f} c"),
            ("чертёж 2 в 2.5-4 мин", len(bpt) > 0 and 150 <= bpt[0] <= 240, fmt_t(bpt[0]) if bpt else "нет"),
            ("чертёж 10 в 47-53 мин", len(bpt) == 9 and 47 * 60 <= bpt[-1] <= 53 * 60, fmt_t(bpt[-1]) if bpt else "нет"),
            ("всё куплено в 58-65 мин", done and 58 * 60 <= tend <= 65 * 60, fmt_t(tend)),
            ("доход не падает после покупки", not drops, f"падений: {len(drops)}"),
        ]
        print("\n=== Проверка ===")
        bad = False
        for name, ok, val in checks:
            print(f"{'PASS' if ok else 'FAIL'}  {name}: {val}")
            bad |= not ok
        if bad:
            sys.exit(1)


if __name__ == "__main__":
    main()
