import fs from "node:fs";

export function readOpenWork(path) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path, "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.title)
      .map((item) => ({
        title: String(item.title),
        due: item.due ? String(item.due) : null,
        notes: item.notes ? String(item.notes) : null,
      }));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export function formatOpenWork(items) {
  if (!items.length) return "Nothing on the open-work list.";
  return items
    .map((item) => {
      const due = item.due ? `, due ${item.due}` : "";
      const notes = item.notes ? `. ${item.notes}` : "";
      return `- ${item.title}${due}${notes}`;
    })
    .join("\n");
}
