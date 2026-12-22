(() => {
  const track = document.getElementById("homeRecentTrack");
  const status = document.getElementById("homeRecentStatus");

  function makeSongCard(song) {
    const link = document.createElement("a");
    link.className = "home-recent-card";
    link.href = `https://www.youtube.com/watch?v=${encodeURIComponent(song.videoId)}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `Watch ${song.title} by ${song.artist} on YouTube`);

    const cover = document.createElement("img");
    cover.src = `https://img.youtube.com/vi/${encodeURIComponent(song.videoId)}/hqdefault.jpg`;
    cover.alt = `Cover for ${song.title} by ${song.artist}`;
    cover.width = 480;
    cover.height = 360;
    cover.loading = "lazy";
    cover.decoding = "async";

    const caption = document.createElement("span");
    caption.className = "home-recent-card-caption";
    const artist = document.createElement("span");
    artist.className = "home-recent-card-artist";
    artist.textContent = song.artist;
    const title = document.createElement("strong");
    title.textContent = song.title;
    caption.append(artist, title);
    link.append(cover, caption);
    return link;
  }

  function renderSongs(songs) {
    const firstSet = document.createElement("div");
    firstSet.className = "home-recent-group";
    songs.forEach((song) => firstSet.append(makeSongCard(song)));

    const secondSet = firstSet.cloneNode(true);
    secondSet.setAttribute("aria-hidden", "true");
    secondSet.querySelectorAll("a").forEach((link) => {
      link.tabIndex = -1;
    });
    track.replaceChildren(firstSet, secondSet);
  }

  async function getRecentProjects(database) {
    const pageSize = 500;
    const projects = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await database
        .from("song_projects")
        .select("video_id,title,artist,created_at")
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      projects.push(...(data || []));
      if (!data || data.length < pageSize) return projects;
    }
  }

  renderSongs(studioSongs);
  status.textContent = "Loading recent projects...";

  (async () => {
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error("Supabase client library did not load.");
    }
    const database = window.supabase.createClient(
      "https://raxiidmenlhuqajxmcrl.supabase.co",
      "sb_publishable_RHMUCJW0b7Y4bjdfz1949g_x4vJ0tiD"
    );
    const projects = await getRecentProjects(database);
    const recentSongs = projects.map((project) => ({
      videoId: project.video_id,
      title: project.title,
      artist: project.artist
    }));
    const recentIds = new Set(recentSongs.map((song) => song.videoId));
    const songs = [...recentSongs, ...studioSongs.filter((song) => !recentIds.has(song.videoId))];
    renderSongs(songs);
    status.textContent = "";
  })().catch((error) => {
    console.error("Could not load recent projects for the homepage.", error);
    status.textContent = "Newest songs are temporarily unavailable. Browse the featured songs above.";
  });
})();
