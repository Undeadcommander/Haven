// index.html repeats these ids so the first paint already has the right theme.
export const themes = [
  { id: "daylight", label: "Daylight", scheme: "light", page: "#f7f8f5", accent: "#224638" },
  { id: "harbor", label: "Harbor", scheme: "light", page: "#f3f6fa", accent: "#24497a" },
  { id: "evergreen", label: "Evergreen", scheme: "dark", page: "#111a15", accent: "#95be86" },
  { id: "graphite", label: "Graphite", scheme: "dark", page: "#141517", accent: "#e6bd72" },
];

export const currentTheme = () =>
  themes.find((theme) => theme.id === document.documentElement.dataset.theme) || themes[0];

export function applyTheme(id) {
  const theme = themes.find((entry) => entry.id === id) || themes[0];
  document.documentElement.dataset.theme = theme.id;
  document.documentElement.dataset.colorScheme = theme.scheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.page);
}
