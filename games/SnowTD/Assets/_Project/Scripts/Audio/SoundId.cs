namespace SnowTD.Audio
{
    /// <summary>
    /// Every one-shot sound the game plays. The editor setup fills <see cref="SoundBank"/> from the folder of the same
    /// name under Assets/_Project/Audio/Sfx, so a new id needs a folder with its clips.
    /// </summary>
    public enum SoundId
    {
        None,
        ShotPistol, ShotSmg, ShotRevolver, ShotRifle, ShotBolt, ShotShotgun,
        ReloadPistol, ReloadRifle, ReloadShotgun, ReloadBolt, EmptyClick,
        ZombieGroan, ZombieAttack, ZombieDeath, ZombieScream, Spit,
        Footstep, Hurt,
        Chop, Scavenge, Pry, Build, WallHit, WallBreak, DoorOpen, DoorClose,
        Explosion, Flame, FirePool, Crow,
        Click, NoticeGood, NoticeWarning, Nightfall,
    }
}
