// The adapter stands in for the plugin host on the private trial page. It only
// exposes reviewed marks against the opened trial. A sketch is untrusted HTML
// and never receives the link secret or an RPC transport.
import React, {
  useContext,
  createContext,
  useEffect,
  useRef,
  useImperativeHandle,
} from "react";
export { ScrollView, TextInput } from "react-native";
const token = location.hash.slice(1);
export const Session = createContext(null);
export async function call(payload) {
  const result = await fetch("/session", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(payload),
  });
  const data = await result.json();
  if (!result.ok && data.kind !== "changed") throw Error("unavailable");
  return data;
}
export const defineRpc = (s) => s;
export const useComposers = () => [];
export function useRpc() {
  const { basis, index, hash, onSent } = useContext(Session);
  return async (payload) => {
    if (payload.id !== "daily") throw Error("id");
    // The journal as it stood when the trial was read. Who a mark may go to
    // is given to the mark by the page itself.
    if (payload.op === "read") return { kind: "map", basis };
    if (payload.op !== "record") throw Error("op");
    const result = await call({
      op: "save",
      basis: payload.basis,
      index,
      hash,
      send: payload.send,
      media: payload.media,
      text: payload.entry.text,
      include: !!payload.entry.context,
    });
    if (result.follow) onSent();
    return result;
  };
}
export const HtmlFrame = React.forwardRef(
  ({ html, onMessage, onLoad, testID, onError }, ref) => {
    const frame = useRef(null);
    const handler = useRef(onMessage);
    handler.current = onMessage;
    useEffect(() => {
      const receive = (e) => {
        if (e.source === frame.current?.contentWindow)
          handler.current?.(e.data);
      };
      window.addEventListener("message", receive);
      return () => window.removeEventListener("message", receive);
    }, []);
    useImperativeHandle(
      ref,
      () => ({
        postMessage: (value) =>
          frame.current?.contentWindow?.postMessage(value, "*"),
      }),
      [],
    );
    const doc =
      '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
      OFFLINE_POLICY +
      '"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      html;
    return (
      <iframe
        ref={frame}
        title="Trial"
        id="view"
        data-testid={testID}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        onLoad={onLoad}
        onError={onError}
        srcDoc={doc}
      />
    );
  },
);

// The browser page draws its own vectors; it has no host icon to lend.
export const Icon = undefined;
