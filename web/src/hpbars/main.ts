import "@ui-sdk/core/web.css";
import "./hpbars.css";
import { mount } from "svelte";
import App from "./App.svelte";

const target = document.getElementById("app");
if (!target) {
  throw new Error("Missing #app mount node");
}

mount(App, { target });
