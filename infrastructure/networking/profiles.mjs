import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
export function profileStore(app, dir = ".moonfall") {
  const file =
    app && /^0x[0-9a-f]{40}$/i.test(app)
      ? dir + "/profiles-" + app.toLowerCase() + ".json"
      : null;
  let profiles = new Map();
  if (file)
    try {
      profiles = new Map(JSON.parse(readFileSync(file, "utf8")).slice(-500));
    } catch (e) {
      if (e.code !== "ENOENT") console.warn("Cannot read player profiles");
    }
  return {
    read: (id) => profiles.get(id),
    save({ id, names, avatars }) {
      profiles.set(id, { names, avatars });
      if (profiles.size > 500) profiles.delete(profiles.keys().next().value);
      if (file)
        try {
          mkdirSync(dir, { recursive: true });
          writeFileSync(file + ".tmp", JSON.stringify([...profiles]), {
            mode: 0o600,
          });
          renameSync(file + ".tmp", file);
        } catch {
          console.warn("Cannot persist player profiles");
        }
    },
  };
}
