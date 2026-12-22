const status = document.querySelector("#assistant-status");
const base = new URL("./", import.meta.url);
try {
  const { boot } = await import("./runtime/index.js");
  const { engine } = await boot("#agent-app", {
    originUrl: base.href,
    sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href
  });
  status.textContent = engine.byokKey && engine.byokKey !== "demo"
    ? "Assistant connected to the catalog."
    : "Add your provider key in AI model settings to use the assistant.";
} catch (error) {
  status.textContent = "The assistant could not load. The catalog is available above.";
  console.error("Assistant startup failed", error);
}
