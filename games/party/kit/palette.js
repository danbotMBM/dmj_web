// Ten player colors whose names are plain words, so "go after Blue" means one thing.
export const PALETTE = {
  red: "#e5322d", orange: "#ff8a1f", yellow: "#ffd21f", green: "#36a83f", cyan: "#31cdf0",
  blue: "#2b59e0", purple: "#8a3fe8", pink: "#ff7dc0", white: "#f8f6f0", black: "#2b2b33",
  wood: "#cfa06a",
};
export const COLOR_IDS = Object.keys(PALETTE).filter((c) => c !== "wood");
export const inkOn = (c) => (["yellow", "white", "cyan", "pink", "orange", "wood"].includes(c) ? "#17233a" : "#ffffff");
export const TEAM_COLORS = ["#ffb81f", "#5a74ff"];   // Team Sun, Team Moon
