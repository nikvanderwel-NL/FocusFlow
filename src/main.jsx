import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App.jsx";

function mountFocusFlowApp() {
  const rootElement = document.getElementById("root");
  if (!rootElement) return;
  rootElement.replaceChildren();
  const appMountNode = document.createElement("div");
  appMountNode.setAttribute("data-focusflow-mount", "true");
  rootElement.appendChild(appMountNode);
  const root = createRoot(appMountNode);
  root.render(<App />);
}

mountFocusFlowApp();
