declare module "@hermes/plugin-sdk" {
  import type { ComponentType, ReactNode, Ref } from "react";

  export const PANES_AREA: "panes";
  export const ROUTES_AREA: string;
  export const SIDEBAR_NAV_AREA: string;
  export const TRANSCRIPT_DIRECTIVE_AREA: "transcript.directives";

  export interface TranscriptDirectiveProps {
    attrs: Readonly<Record<string, string>>;
    source: string;
    streaming: boolean;
    sessionId: null | string;
  }

  export interface SandboxedFrameProps {
    src: string;
    title: string;
    sandbox?: string;
    className?: string;
    style?: React.CSSProperties;
    ref?: Ref<HTMLIFrameElement>;
    onLoad?: React.ReactEventHandler<HTMLIFrameElement>;
    onError?: React.ReactEventHandler<HTMLIFrameElement>;
  }

  export const SandboxedFrame: ComponentType<SandboxedFrameProps>;
  export const Button: ComponentType<
    React.ButtonHTMLAttributes<HTMLButtonElement> & {
      variant?: string;
      size?: string;
    }
  >;

  export function useValue<T>(atom: { get(): T; listen(fn: (v: T) => void): () => void }): T;

  export interface PluginContribution {
    id: string;
    area: string;
    title?: string;
    order?: number;
    when?: () => boolean;
    enabled?: boolean;
    render?: () => ReactNode;
    data?: unknown;
  }

  export interface PluginContext {
    readonly source: string;
    register(c: PluginContribution): () => void;
    registerMany(cs: PluginContribution[]): () => void;
    onDispose(fn: () => void): void;
    setTimeout(fn: () => void, ms: number): () => void;
    setInterval(fn: () => void, ms: number): () => void;
    addEventListener(
      target: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: AddEventListenerOptions | boolean,
    ): () => void;
    rest<T = unknown>(
      path: string,
      options?: { method?: string; body?: unknown; headers?: Record<string, string> },
    ): Promise<T>;
  }

  export interface HermesPlugin {
    id: string;
    name: string;
    description?: string;
    register(ctx: PluginContext): void;
  }

  export const host: {
    state: {
      activeSessionId: { get(): string | null; listen(fn: (v: string | null) => void): () => void };
      focusedSessionId: { get(): string | null; listen(fn: (v: string | null) => void): () => void };
      focusedStoredSessionId: { get(): string | null; listen(fn: (v: string | null) => void): () => void };
      model: { get(): string; listen(fn: (v: string) => void): () => void };
    };
    notify(message: string): void;
    notifyError(message: string): void;
    navigate(path: string): void;
    openWorkspace?(
      id: string,
      options: {
        title?: string;
        surface?: "tool-panel" | "workspace";
        minWidth?: string;
        render: () => ReactNode;
        onClose?: () => void;
      },
    ): () => void;
    composer: {
      insertText(sessionId: string | null, text: string, opts?: { mode?: "block" | "inline" | "prefix" }): Promise<boolean>;
      submit(sessionId: string | null, text: string): boolean;
      focus(sessionId?: string | null): void;
    };
    os?: {
      writeClipboard(text: string): Promise<boolean>;
    };
  };
}
