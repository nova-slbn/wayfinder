import { build } from "esbuild";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

// Build standalone scripts. No imports from Paseo's React instance cross the frame.
export async function scripts() {
  const bundle = async (contents) =>
    (
      await build({
        stdin: { contents, resolveDir: resolve(import.meta.dirname, "..") },
        platform: "browser",
        format: "iife",
        bundle: true,
        minify: true,
        write: false,
        legalComments: "inline",
        define: { "process.env.NODE_ENV": '"production"' },
      })
    ).outputFiles[0].text;
  return {
    WF_REACT: JSON.stringify(
      await bundle(`import React from 'react';
    import * as dom from 'react-dom';import * as client from 'react-dom/client';
    window.React=React;window.ReactDOM={...dom,...client};`),
    ),
    WF_JSX: JSON.stringify(
      await bundle(
        readFileSync(resolve(import.meta.dirname, "jsx.js"), "utf8"),
      ),
    ),
  };
}
