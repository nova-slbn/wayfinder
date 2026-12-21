import { transform } from "sucrase";
// Only this opaque frame runs the result. No eval, host bridges or module fetches.
document.addEventListener(
  "DOMContentLoaded",
  () => {
    const modules = new Map([
      ["react", window.React],
      ["react-dom", window.ReactDOM],
      ["react-dom/client", window.ReactDOM],
    ]);
    const load = (name) => {
      if (!modules.has(name)) throw Error("WF-MODULE");
      return modules.get(name);
    };
    for (const node of document.querySelectorAll("script")) {
      if (!/^(text\/(jsx|babel)|application\/jsx)$/i.test(node.type.trim()))
        continue;
      if (node.hasAttribute("src")) throw Error("WF-EXTERNAL");
      const { code } = transform(node.textContent, {
        transforms: ["jsx", "imports"],
        production: true,
      });
      const script = document.createElement("script");
      // Each module gets a separate lexical scope. HTML script text is never reparsed as markup.
      Object.assign(script, { load });
      script.textContent =
        "(function(require,exports){\n" +
        code +
        "\n})(document.currentScript.load,{});";
      node.after(script);
    }
  },
  { once: true },
);
