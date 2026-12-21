import React, { useEffect, useState } from "react";
import { call } from "./host";
export { HtmlFrame, defineRpc, Icon, TextInput, ScrollView, useComposers } from "./host";
export const defineSettings = (x) => x;
export const SidebarRow = () => null;
const rpc = (method, input) =>
  call({ op: "rpc", method, input }).then((r) => {
    if (r?.kind === "changed")
      throw Error("A different round\nI kept your draft here. The trial has changed.\nOpen the new revision from wayfinder.\nWF-DESK-CHANGED");
    return r;
  });
const functions = new Map();
export function useRpc(contract) {
  if (!functions.has(contract.name)) functions.set(contract.name, (input) => rpc(contract.name, input));
  return functions.get(contract.name);
}
export const copyText = (text) => navigator.clipboard.writeText(text);
export const openExternalUrl = async (url) => {
  if (/^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener,noreferrer");
};
const notify = (msg) => window.dispatchEvent(new CustomEvent("notice", { detail: typeof msg === "string" ? msg : msg.message }));
const toast = { show: notify, error: notify };
export const useToast = () => toast;
const paseo = { agents: { ref: (id) => ({ timeline: { refetch: () => rpc("timeline", { id }) } }) } };
export const usePaseo = () => paseo;
export function useSettings() {
  const [data, update] = useState({ status: "loading" });
  useEffect(() => {
    rpc("settings.preferences.read", {})
      .then(update)
      .catch(() =>
        update({
          status: "invalid",
          error: "Settings unavailable\nI could not read the saved preferences.\nReopen settings.\nWF-DESK-SETTINGS",
        }),
      );
  }, []);
  return {
    ...data,
    async save(values, revision) {
      const r = await rpc("settings.preferences.write", { values, revision });
      if (r.status !== "saved") {
        update({ ...data, saveError: r.error });
        return false;
      }
      update({ ...r, status: "ready" });
      return true;
    },
  };
}
export const Modal = ({ open, title, children, onOpenChange }) =>
  open ? (
    <div role="dialog" aria-label={title} style={{ position: "fixed", inset: 20, background: "#222a3c", padding: 20 }}>
      <button onClick={() => onOpenChange(false)}>close</button>
      {children}
    </div>
  ) : null;
Modal.Content = ({ children }) => <>{children}</>;
export const ExternalLink = ({ children, href }) => (
  <a href={href} rel="noreferrer" target="_blank">
    {children}
  </a>
);
