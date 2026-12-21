// The private trial page. The view and its rules live with the star; this
// entry only joins them to the session the link opened.
import React from "react";
import { createRoot } from "react-dom/client";
import { call, Session } from "./host";
import { TrialPage } from "../star/browser-page";
createRoot(document.querySelector("#root")).render(
  <TrialPage call={call} Session={Session} />,
);
