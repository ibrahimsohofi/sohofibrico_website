import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/chrome.css";
import "./styles/commerce.css";
import "./styles/pages.css";
import "./styles/info.css";
import "./styles/auth.css";
import "./styles/rtl.css";
import App from "./App.tsx";
import { ShopProvider } from "./lib/context";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Failed to find root element");
}

createRoot(rootElement).render(
  <ShopProvider>
    <App />
  </ShopProvider>,
);
