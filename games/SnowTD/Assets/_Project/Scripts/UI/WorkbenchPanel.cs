using System.Collections.Generic;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.Research;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>
    /// The workbench window (K, or a click on a bench): the research tree by branch with a card for the picked node,
    /// and the crafting recipes with the queue. The world keeps running; only the mouse is taken from it. Reports
    /// finished research and crafted batches.
    /// </summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class WorkbenchPanel : MonoBehaviour
    {
        const float RowHeight = 62f, TreeTop = 20f, NodeHeight = 52f;
        static readonly ResourceType[] Shown =
        {
            ResourceType.Wood, ResourceType.Scrap, ResourceType.Fuel, ResourceType.Components, ResourceType.Powder,
            ResourceType.Ammo, ResourceType.Medicine, ResourceType.Molotovs, ResourceType.Grenades,
        };

        [SerializeField] InputActionAsset actions;

        VisualElement _links;
        VisualElement _overlay, _res, _treePage, _craftPage, _tree, _cost, _curBar, _curFill, _recipes, _queue;
        Label _worker, _curLabel, _dTitle, _dOpens, _dParent, _dBlueprint, _qState;
        Button _tabTree, _tabCraft, _go;
        readonly Dictionary<string, Button> _nodes = new Dictionary<string, Button>();
        InputAction _toggle;
        Workshop _shop;
        TechNode _selected = TechTree.Nodes[0];
        bool _craftTab;
        float _refresh;

        public bool IsOpen { get; private set; }

        void OnEnable()
        {
            var root = GetComponent<UIDocument>().rootVisualElement;
            _overlay = root.Q("wb-overlay");
            _res = root.Q("wb-res");
            _treePage = root.Q("wb-tree-page");
            _craftPage = root.Q("wb-craft-page");
            _tree = root.Q("wb-tree");
            _cost = root.Q("wb-d-cost");
            _curBar = root.Q("wb-cur-bar");
            _curFill = root.Q("wb-cur-fill");
            _recipes = root.Q("wb-recipes");
            _queue = root.Q("wb-queue");
            _worker = root.Q<Label>("wb-worker");
            _curLabel = root.Q<Label>("wb-cur-label");
            _dTitle = root.Q<Label>("wb-d-title");
            _dOpens = root.Q<Label>("wb-d-opens");
            _dParent = root.Q<Label>("wb-d-parent");
            _dBlueprint = root.Q<Label>("wb-d-blueprint");
            _qState = root.Q<Label>("wb-q-state");
            _tabTree = root.Q<Button>("wb-tab-tree");
            _tabCraft = root.Q<Button>("wb-tab-craft");
            _go = root.Q<Button>("wb-d-go");
            root.Q<Button>("wb-close").RegisterCallback<ClickEvent>(_ => Close());
            _tabTree.RegisterCallback<ClickEvent>(_ => { _craftTab = false; Refresh(); });
            _tabCraft.RegisterCallback<ClickEvent>(_ => { _craftTab = true; Refresh(); });
            _go.RegisterCallback<ClickEvent>(_ => OnGo());
            BuildTree();
            _overlay.style.display = DisplayStyle.None;
            if (actions != null) _toggle = actions.FindActionMap(InputDefinition.PlayerMap, true).FindAction(InputDefinition.Workshop, false);
        }

        void Start()
        {
            Workbench.WindowRequested += Open;
            _shop = Workshop.Current;
            _shop.Changed += OnChanged;
            _shop.Researched += OnResearched;
            _shop.Crafted += OnCrafted;
        }

        void OnDestroy()
        {
            Workbench.WindowRequested -= Open;
            if (_shop != null)
            {
                _shop.Changed -= OnChanged;
                _shop.Researched -= OnResearched;
                _shop.Crafted -= OnCrafted;
            }
            InputFocus.Set(this, false);
        }

        void OnChanged() { if (IsOpen) Refresh(); }
        static void OnResearched(TechNode n) => Notifications.Post($"Исследовано: {n.Name}. {n.Opens}", NoticeKind.Good);
        static void OnCrafted(CraftRecipe r) => Notifications.Post($"Верстак: готово — {r.Name} +{r.Output.amount}", NoticeKind.Good);

        public void Open()
        {
            if (IsOpen) return;
            if (GameSession.Instance != null && GameSession.Instance.Result != SessionResult.Playing) return;
            IsOpen = true;
            _overlay.style.display = DisplayStyle.Flex;
            InputFocus.Set(this, true);
            Refresh();
        }

        public void Close()
        {
            if (!IsOpen) return;
            IsOpen = false;
            _overlay.style.display = DisplayStyle.None;
            InputFocus.Set(this, false);
        }

        void Update()
        {
            if (_toggle != null && _toggle.WasPressedThisFrame()) { if (IsOpen) Close(); else Open(); }
            if (!IsOpen) return;
            if (Keyboard.current != null && Keyboard.current.escapeKey.wasPressedThisFrame) { Close(); return; }
            if ((_refresh -= Time.unscaledDeltaTime) > 0f) return;
            _refresh = 0.2f;
            RefreshLive();
        }

        // ---------- layout ----------

        void BuildTree()
        {
            _tree.Clear();
            _nodes.Clear();
            var links = _links = new VisualElement { pickingMode = PickingMode.Ignore };
            links.style.position = Position.Absolute;
            links.style.left = 0; links.style.top = 0; links.style.right = 0; links.style.bottom = 0;
            links.generateVisualContent += DrawLinks;
            _tree.Add(links);
            for (int b = 0; b < 4; b++)
            {
                var head = new Label(TechTree.BranchName((TechBranch)b).ToUpperInvariant());
                head.AddToClassList("wb-branch");
                head.style.left = Length.Percent(b * 25f);
                _tree.Add(head);
            }
            foreach (var node in TechTree.Nodes)
            {
                var n = node;
                var button = new Button(() => { _selected = n; Refresh(); }) { name = $"wb-node-{n.Id}" };
                button.AddToClassList("wb-node");
                button.style.left = Length.Percent((int)n.Branch * 25f);
                button.style.width = Length.Percent(23.5f);
                button.style.top = TreeTop + n.Row * RowHeight;
                var title = new Label(n.NeedsBlueprint ? $"{n.Name} (чертёж)" : n.Name);
                title.AddToClassList("wb-node-name");
                var sub = new Label();
                sub.AddToClassList("wb-node-sub");
                button.Add(title);
                button.Add(sub);
                _tree.Add(button);
                _nodes[n.Id] = button;
            }
            _tree.RegisterCallback<GeometryChangedEvent>(_ => links.MarkDirtyRepaint());
        }

        // Parent → child: down the left edge of the parent column, then across into the child.
        void DrawLinks(MeshGenerationContext ctx)
        {
            float w = _tree.contentRect.width;
            if (w <= 0f) return;
            var p = ctx.painter2D;
            p.lineWidth = 2f;
            foreach (var n in TechTree.Nodes)
            {
                if (n.Parent == null) continue;
                var parent = TechTree.Node(n.Parent);
                float x = (int)parent.Branch * w * 0.25f + 14f;
                float y1 = TreeTop + parent.Row * RowHeight + NodeHeight;
                float y2 = TreeTop + n.Row * RowHeight + NodeHeight * 0.5f;
                float x2 = (int)n.Branch * w * 0.25f;
                p.strokeColor = Workshop.Current.IsDone(parent.Id) ? new Color(0.37f, 0.66f, 0.42f) : new Color(0.29f, 0.35f, 0.4f);
                p.BeginPath();
                p.MoveTo(new Vector2(x, y1));
                p.LineTo(new Vector2(x, y2));
                p.LineTo(new Vector2(x2, y2));
                p.Stroke();
            }
        }

        // ---------- refresh ----------

        static ResourceBank Bank => BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;

        void Refresh()
        {
            _tabTree.EnableInClassList("wb-tab-on", !_craftTab);
            _tabCraft.EnableInClassList("wb-tab-on", _craftTab);
            _treePage.style.display = _craftTab ? DisplayStyle.None : DisplayStyle.Flex;
            _craftPage.style.display = _craftTab ? DisplayStyle.Flex : DisplayStyle.None;
            if (_craftTab) BuildRecipes();
            else RefreshDetail();
            RefreshLive();
            _links?.MarkDirtyRepaint();
        }

        /// <summary>Things that change while the window is open: stock, progress, who is at the bench.</summary>
        void RefreshLive()
        {
            var shop = Workshop.Current;
            var bank = Bank;
            _res.Clear();
            foreach (var t in Shown)
            {
                var chip = new Label($"{ResourceNames.Short(t)} {(bank != null ? bank.Get(t) : 0)}");
                chip.AddToClassList("wb-chip");
                _res.Add(chip);
            }

            string who = Workbench.Worker;
            bool working = who != null;
            _worker.text = Workbench.All.Count == 0 ? "Верстак не построен: X → База → Верстак"
                : working ? $"Работает: {who}" : "У верстака никого: работа стоит (F рядом или приказ «Мастерская»)";
            _worker.EnableInClassList("wb-idle", !working);

            if (shop.Active != null)
            {
                _curLabel.text = $"{shop.Active.Name} — {Mathf.FloorToInt(shop.Progress / shop.Active.Seconds * 100f)}%";
                _curFill.style.width = Length.Percent(shop.Progress / shop.Active.Seconds * 100f);
            }
            else
            {
                _curLabel.text = "Исследование не выбрано: выберите узел и нажмите «Исследовать»";
                _curFill.style.width = 0;
            }
            _curBar.EnableInClassList("wb-bar-paused", !working);

            foreach (var n in TechTree.Nodes)
            {
                var button = _nodes[n.Id];
                var state = shop.StateOf(n);
                button.EnableInClassList("wb-done", state == TechState.Done);
                button.EnableInClassList("wb-active", state == TechState.Active);
                button.EnableInClassList("wb-avail", state == TechState.Available);
                button.EnableInClassList("wb-locked", state == TechState.Locked);
                button.EnableInClassList("wb-nobp", state == TechState.NeedsBlueprint);
                button.EnableInClassList("wb-sel", n == _selected);
                button.Q<Label>(className: "wb-node-sub").text = state switch
                {
                    TechState.Done => "исследовано",
                    TechState.Active => $"идёт: {Mathf.FloorToInt(shop.Progress / n.Seconds * 100f)}%",
                    TechState.NeedsBlueprint => "нужен чертёж",
                    TechState.Locked => $"после: {TechTree.Node(n.Parent).Name}",
                    _ => $"{Minutes(n.Seconds)} · {ResourceNames.Join(n.Cost)}",
                };
            }
            if (_craftTab) RefreshQueue();
        }

        void RefreshDetail()
        {
            var shop = Workshop.Current;
            var n = _selected;
            _dTitle.text = n.Name;
            _dOpens.text = n.Opens;
            bool parentOk = n.Parent == null || shop.IsDone(n.Parent);
            _dParent.text = n.Parent == null ? string.Empty : $"{(parentOk ? "✓" : "✗")} Сначала: {TechTree.Node(n.Parent).Name}";
            _dParent.EnableInClassList("wb-ok", parentOk);
            _dParent.EnableInClassList("wb-bad", !parentOk);
            bool bp = !n.NeedsBlueprint || shop.HasBlueprint(n.Id);
            _dBlueprint.text = !n.NeedsBlueprint ? string.Empty
                : bp ? "✓ Чертёж найден" : "✗ Нужен чертёж: тайники, запертые склады, спасённые выжившие";
            _dBlueprint.EnableInClassList("wb-ok", bp);
            _dBlueprint.EnableInClassList("wb-bad", !bp);

            var bank = Bank;
            _cost.Clear();
            foreach (var c in n.Cost)
            {
                var chip = new Label(c.ToString());
                chip.AddToClassList("wb-cost");
                chip.EnableInClassList("wb-short", bank == null || bank.Get(c.type) < c.amount);
                _cost.Add(chip);
            }
            var time = new Label($"{Minutes(n.Seconds)} работы");
            time.AddToClassList("wb-cost");
            _cost.Add(time);

            if (shop.Active == n) { _go.text = "Отменить (вернуть ресурсы)"; _go.SetEnabled(true); return; }
            string why = shop.WhyNot(n, bank);
            _go.text = why.Length == 0 ? "Исследовать" : char.ToUpper(why[0]) + why.Substring(1);
            _go.SetEnabled(why.Length == 0);
        }

        void OnGo()
        {
            var shop = Workshop.Current;
            if (shop.Active == _selected) shop.CancelResearch(Bank);
            else shop.StartResearch(_selected, Bank);
            Refresh();
        }

        void BuildRecipes()
        {
            _recipes.Clear();
            var shop = Workshop.Current;
            var bank = Bank;
            foreach (var recipe in TechTree.Recipes)
            {
                var r = recipe;
                bool known = Workshop.RecipeOpen(r);
                var row = new VisualElement();
                row.AddToClassList("wb-recipe");
                row.EnableInClassList("wb-recipe-off", !known);
                var text = new VisualElement();
                text.AddToClassList("wb-recipe-text");
                var name = new Label(r.Name);
                name.AddToClassList("wb-recipe-name");
                var io = new Label($"{ResourceNames.Join(r.Inputs)} → {r.Output} · {shop.RecipeSeconds(r):0} с");
                io.AddToClassList("wb-recipe-io");
                text.Add(name);
                text.Add(io);
                if (!known)
                {
                    var lockLabel = new Label($"Нужно исследование: {TechTree.Node(r.RequiresTech).Name}");
                    lockLabel.AddToClassList("wb-recipe-lock");
                    text.Add(lockLabel);
                }
                row.Add(text);
                foreach (int count in new[] { 1, 5 })
                {
                    int n = count;
                    var add = new Button(() => Enqueue(r, n)) { text = $"+{n}" };
                    add.AddToClassList("wb-button");
                    add.SetEnabled(known && bank != null && bank.CanAfford(r.Inputs));
                    row.Add(add);
                }
                _recipes.Add(row);
            }
            RefreshQueue();
        }

        void Enqueue(CraftRecipe r, int count)
        {
            // On the test map recipes are open without research; the workshop still checks its own knowledge.
            if (!Location.Active && r.RequiresTech != null) Workshop.Current.Grant(r.RequiresTech);
            if (Workshop.Current.Enqueue(r, count, Bank) == 0) Notifications.Post("Не хватает ресурсов", NoticeKind.Warning);
            Refresh();
        }

        void RefreshQueue()
        {
            var shop = Workshop.Current;
            _queue.Clear();
            for (int i = 0; i < shop.Queue.Count; i++)
            {
                var job = shop.Queue[i];
                int index = i;
                var row = new VisualElement();
                row.AddToClassList("wb-qi");
                var name = new Label($"{job.Recipe.Name} → {job.Recipe.Output.amount}");
                name.AddToClassList("wb-qi-name");
                row.Add(name);
                if (i == 0)
                {
                    var bar = new VisualElement();
                    bar.AddToClassList("wb-bar");
                    var fill = new VisualElement();
                    fill.AddToClassList("wb-bar-fill");
                    fill.style.width = Length.Percent(job.Progress / shop.RecipeSeconds(job.Recipe) * 100f);
                    bar.Add(fill);
                    row.Add(bar);
                }
                else
                {
                    var wait = new Label("ждёт");
                    wait.AddToClassList("wb-qi-wait");
                    row.Add(wait);
                }
                var cancel = new Button(() => { Workshop.Current.Dequeue(index, Bank); Refresh(); }) { text = "✕" };
                cancel.AddToClassList("wb-button");
                cancel.AddToClassList("wb-small");
                row.Add(cancel);
                _queue.Add(row);
            }
            _qState.text = shop.Queue.Count == 0 ? "Пусто. Ресурсы списываются при добавлении, отмена возвращает их."
                : shop.Active != null ? $"Крафт ждёт, пока идёт исследование «{shop.Active.Name}»: верстак делает одно дело."
                : Workbench.Worker == null ? "Пауза: у верстака никого." : "Крафт идёт по очереди.";
        }

        static string Minutes(float seconds)
        {
            int s = Mathf.CeilToInt(seconds);
            return s >= 60 ? $"{s / 60} мин {s % 60:00} с" : $"{s} с";
        }
    }
}
