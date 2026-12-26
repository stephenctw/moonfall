importScripts("pyodide.js");

async function initialize() {
  const runtime = await loadPyodide({
    indexURL: new URL("./", self.location.href).href,
  });
  await runtime.loadPackage("cryptography");
  const sources = await (await fetch("game.json")).json();
  for (const [path, source] of Object.entries(sources)) {
    runtime.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
    runtime.FS.writeFile(path, source);
  }
  runtime.runPython("import json\nfrom infrastructure.demo import simulate");
  return runtime;
}

let ready;
self.onmessage = async ({ data }) => {
  try {
    const runtime = await (ready ??= initialize());
    runtime.globals.set("commands", JSON.stringify(data));
    self.postMessage(
      JSON.parse(
        runtime.runPython("json.dumps(simulate(json.loads(commands)))"),
      ),
    );
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
