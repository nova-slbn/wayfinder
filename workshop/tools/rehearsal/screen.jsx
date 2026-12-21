import { createRoot } from "react-dom/client";
import { LineScreen } from "../../client/line.tsx";
const root = createRoot(document.querySelector("#root"));
const theme = { colors:{} };
function draw() {
  root.render(<LineScreen layout={{platform:"web", compact:innerWidth<600}} params={{}} theme={theme}/>);
}
draw();
addEventListener("resize", draw);
