using System;
using System.Collections.Generic;
using SnowTD.Core;
using SnowTD.Economy;

namespace SnowTD.Research
{
    public enum TechState { Done, Active, Available, Locked, NeedsBlueprint }

    /// <summary>
    /// What the squad knows and what its workbench is busy with: researched nodes, found blueprints, the research in
    /// progress and the crafting queue. One for the whole journey (survives location changes, reset from the main
    /// menu). The bench does one thing at a time: research first, then the queue. Costs are paid when a job starts
    /// and returned when it is cancelled. Pure C#; <see cref="Workbench"/> feeds it work.
    /// </summary>
    public sealed class Workshop
    {
        public sealed class Job
        {
            public CraftRecipe Recipe;
            public float Progress;
        }

        public static Workshop Current { get; private set; } = new Workshop();

        /// <summary>A new journey starts with nothing researched.</summary>
        public static void Reset() => Current = new Workshop();

        readonly HashSet<string> _done = new HashSet<string>();
        readonly HashSet<string> _blueprints = new HashSet<string>();
        readonly List<Job> _queue = new List<Job>();

        public TechNode Active { get; private set; }
        public float Progress { get; private set; }
        public IReadOnlyList<Job> Queue => _queue;
        public bool HasWork => Active != null || _queue.Count > 0;

        public event Action<TechNode> Researched;
        public event Action<CraftRecipe> Crafted;
        public event Action Changed;

        public bool IsDone(string id) => id != null && _done.Contains(id);
        public bool HasBlueprint(string id) => _blueprints.Contains(id);
        public int BlueprintCount => _blueprints.Count;

        /// <summary>Bench work speed from research (verstak level 2).</summary>
        public float SpeedMultiplier => IsDone(TechTree.Bench2) ? 1.5f : 1f;
        public float CaravanMultiplier => HasEffect(TechEffect.BigCaravan) ? 1.2f : 1f;

        bool HasEffect(TechEffect effect)
        {
            foreach (var n in TechTree.Nodes) if (n.Effect == effect && _done.Contains(n.Id)) return true;
            return false;
        }

        public void AddBlueprint(string nodeId)
        {
            if (_blueprints.Add(nodeId)) Changed?.Invoke();
        }

        /// <summary>Marks a node researched without work (tests, debug, carried-over saves).</summary>
        public void Grant(string nodeId)
        {
            if (_done.Add(nodeId)) Changed?.Invoke();
        }

        public TechState StateOf(TechNode node)
        {
            if (_done.Contains(node.Id)) return TechState.Done;
            if (Active == node) return TechState.Active;
            if (node.Parent != null && !_done.Contains(node.Parent)) return TechState.Locked;
            if (node.NeedsBlueprint && !_blueprints.Contains(node.Id)) return TechState.NeedsBlueprint;
            return TechState.Available;
        }

        public bool RecipeKnown(CraftRecipe recipe) => recipe.RequiresTech == null || _done.Contains(recipe.RequiresTech);

        /// <summary>Seconds of work for one batch (the press halves cartridges).</summary>
        public float RecipeSeconds(CraftRecipe recipe) =>
            recipe.Output.type == ResourceType.Ammo && HasEffect(TechEffect.FastAmmo) ? recipe.Seconds * 0.5f : recipe.Seconds;

        /// <summary>Why a node cannot be started now (empty when it can).</summary>
        public string WhyNot(TechNode node, ResourceBank bank)
        {
            switch (StateOf(node))
            {
                case TechState.Done: return "уже исследовано";
                case TechState.Active: return "уже идёт";
                case TechState.Locked: return $"сначала «{TechTree.Node(node.Parent).Name}»";
                case TechState.NeedsBlueprint: return "нужен чертёж";
            }
            if (Active != null) return $"верстак занят: «{Active.Name}»";
            if (bank == null || !bank.CanAfford(node.Cost)) return "не хватает ресурсов";
            return string.Empty;
        }

        public bool StartResearch(TechNode node, ResourceBank bank)
        {
            if (WhyNot(node, bank).Length > 0 || !bank.TrySpend(node.Cost)) return false;
            Active = node;
            Progress = 0f;
            Changed?.Invoke();
            return true;
        }

        /// <summary>Stops the research in progress and returns its cost.</summary>
        public void CancelResearch(ResourceBank bank)
        {
            if (Active == null) return;
            bank?.Add(Active.Cost);
            Active = null;
            Progress = 0f;
            Changed?.Invoke();
        }

        /// <summary>Queues up to <paramref name="count"/> batches, paying for each; returns how many went in.</summary>
        public int Enqueue(CraftRecipe recipe, int count, ResourceBank bank)
        {
            if (!RecipeKnown(recipe) || bank == null) return 0;
            int added = 0;
            while (added < count && bank.TrySpend(recipe.Inputs))
            {
                _queue.Add(new Job { Recipe = recipe });
                added++;
            }
            if (added > 0) Changed?.Invoke();
            return added;
        }

        /// <summary>Removes a queued batch and returns its inputs.</summary>
        public void Dequeue(int index, ResourceBank bank)
        {
            if (index < 0 || index >= _queue.Count) return;
            bank?.Add(_queue[index].Recipe.Inputs);
            _queue.RemoveAt(index);
            Changed?.Invoke();
        }

        /// <summary>
        /// Someone worked at the bench for <paramref name="seconds"/> (already scaled by their skill). Research goes
        /// first; crafted goods land in <paramref name="bank"/>. Leftover time carries into the next batch.
        /// </summary>
        public void Work(float seconds, ResourceBank bank)
        {
            float left = seconds * SpeedMultiplier;
            while (left > 0f)
            {
                if (Active != null)
                {
                    float need = Active.Seconds - Progress;
                    if (left < need) { Progress += left; return; }
                    left -= need;
                    var node = Active;
                    _done.Add(node.Id);
                    Active = null;
                    Progress = 0f;
                    Researched?.Invoke(node);
                    Changed?.Invoke();
                    continue;
                }
                if (_queue.Count == 0) return;
                var job = _queue[0];
                float rest = RecipeSeconds(job.Recipe) - job.Progress;
                if (left < rest) { job.Progress += left; return; }
                left -= rest;
                _queue.RemoveAt(0);
                bank?.Add(job.Recipe.Output.type, job.Recipe.Output.amount);
                Crafted?.Invoke(job.Recipe);
                Changed?.Invoke();
            }
        }

        // ---------- saves ----------

        public SnowTD.Saves.WorkshopSave Capture()
        {
            var save = new SnowTD.Saves.WorkshopSave { active = Active != null ? Active.Id : string.Empty, progress = Progress };
            save.done.AddRange(_done);
            save.blueprints.AddRange(_blueprints);
            foreach (var job in _queue) save.queue.Add(new SnowTD.Saves.JobSave { recipe = job.Recipe.Id, progress = job.Progress });
            return save;
        }

        /// <summary>Back to a saved bench; jobs were paid for when they were started.</summary>
        public void Restore(SnowTD.Saves.WorkshopSave save)
        {
            _done.Clear();
            _done.UnionWith(save.done);
            _blueprints.Clear();
            _blueprints.UnionWith(save.blueprints);
            Active = string.IsNullOrEmpty(save.active) ? null : TechTree.Node(save.active);
            Progress = Active != null ? save.progress : 0f;
            _queue.Clear();
            foreach (var job in save.queue)
            {
                var recipe = TechTree.Recipe(job.recipe);
                if (recipe != null) _queue.Add(new Job { Recipe = recipe, Progress = job.progress });
            }
            Changed?.Invoke();
        }

        // ---------- what the game may use right now ----------

        /// <summary>Locks apply on journey locations only; the test map keeps everything open.</summary>
        public static bool BuildableOpen(string buildableName)
        {
            if (!Location.Active) return true;
            var node = TechTree.NodeFor(buildableName);
            return node == null || Current.IsDone(node.Id);
        }

        public static bool RecipeOpen(CraftRecipe recipe) => !Location.Active || Current.RecipeKnown(recipe);
    }
}
