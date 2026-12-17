// Single source of truth for the feature-card grids shown on the home, blogs,
// and games landing pages. Previously these were hand-maintained arrays of
// `*_md.html` fragment paths fetched and transformed in the browser; now the
// cards.njk macro renders them at build time from this data.
const cards = {
  metro: {
    title: "Metro List",
    href: "/games/metro/",
    description:
      "Mark off every WMATA metro stop you have visited. I found that I had already visited 30% of the stations in just 3 years. Just passing through does not count, you gotta get out and do something.",
  },
  paper_plane: {
    title: "Paper Plane",
    href: "/games/paper-plane/",
    description:
      "Use your phone as a controller to guide a paper plane using motion controls. I'm interested in how your cell phone can be a unique controller for all kinds of web games. This is my first crack at it.",
  },
  trivia: {
    title: "The Daily Board",
    href: "/games/trivia/",
    description:
      "Challenge yourself in this daily trivia game in a Jeopardy style.",
  },
  holdem: {
    title: "Texas Tile Tussle",
    href: "/games/holdem/",
    description:
      "Poker meets Scrabble in a game to spell the strongest word in your hand.",
  },
  bingo: {
    title: "Bingo Board Generator",
    href: "/games/bingo/",
    description:
      "Create a custom bingo board with your own entries and share the board with anyone.",
  },
  doggone: {
    title: "Doggone",
    href: "https://dangertimmy.itch.io/doggone",
    description:
      "Experience the award-winning sound design in this visual novel about a mysterious world and a lost dog. It was made during a 48-hour game-making marathon called a game jam. It was my first one and it was super fun!",
  },
  indiana_bones: {
    title: "Indiana Bones",
    href: "https://clionstudios.com",
    description:
      "Dig deep in this paleontology game about pushing your luck! After 3 years, the idea of doing a game jam made it out of the group chat.",
  },
  recall: {
    title: "Recall in the Age of AI",
    href: "/blogs/recall/",
    description:
      "AI makes information effortless to find, but what's the cost of outsourcing your memory? Read to hear about the techniques I've used to turn the generative word machine into a tool for retention.",
  },
  race_results: {
    title: "Half Marathon Race Results",
    href: "/blogs/race_results/",
    description:
      "Hear my reflections on my first ever half marathon and how it relates to the importance of goal setting and habit.",
  },
  running: {
    title: "Half Marathon Training",
    href: "/blogs/running/",
    description:
      "Check out my training regime for the 2026 Alexandria half marathon. Come see if I'm sticking to my plan or not.",
  },
  twinkle: {
    title: "The Perfect Christmas Lights, Overengineered",
    href: "/blogs/twinkle/",
    description:
      "Modern LED Christmas lights don't have the same cozy magic as the old ones. I dive deep down the rabbit hole of the electromagnetic properties of the old ones to capture that cozy magic with modern technology.",
  },
  ddns: {
    title: "Dynamic DNS for Home Hosting",
    href: "/blogs/ddns/",
    description:
      "Here is a breakdown of how I host this site and avoid paying for an annoying website hosting service while still having control over all the capabilities this site can have.",
  },
  webgpu: {
    title: "Google WebGPU Experiments",
    href: "/blogs/webgpu/",
    description:
      "My first intro into the world of GPU shader languages. Click here to play around with an interactive Conway's Game of Life running entirely on your GPU.",
  },
  bitflip: {
    title: "Cosmic Ray Memory Corruption",
    href: "/blogs/bitflip/",
    description:
      "Computer memory can be and has been affected by cosmic rays and alpha particles, but do they affect the average computer? I investigate RAM errors on a statically allocated chunk of memory over time with not so surprising results.",
  },
  photos: {
    title: "Photo Gallery",
    href: "/photos/",
    description:
      "Enjoy some of my photography from around the world in a simple gallery view.",
  },
};

module.exports = {
  home: [
    cards.metro,
    cards.paper_plane,
    cards.trivia,
    cards.indiana_bones,
    cards.recall,
    cards.holdem,
    cards.race_results,
    cards.running,
    cards.twinkle,
    cards.ddns,
    cards.webgpu,
    cards.photos,
  ],
  blogs: [
    cards.recall,
    cards.race_results,
    cards.running,
    cards.twinkle,
    cards.ddns,
    cards.bitflip,
    cards.webgpu,
  ],
  games: [
    cards.metro,
    cards.paper_plane,
    cards.trivia,
    cards.indiana_bones,
    cards.holdem,
    cards.bingo,
    cards.doggone,
  ],
};
