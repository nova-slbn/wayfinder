import {Ink} from "../ink";
import {workspaceLink} from "../web";
import {HtmlFile} from "../../wayfinder/star/conversation-app";
import { Icon as PaseoIcon, Modal, copyText, useToast } from "@getpaseo/plugin/client/react-native";
import { ImageLightbox } from "./image-lightbox";
import { ExternalLink } from "@getpaseo/plugin/client/ui";
import React, { useContext, useEffect, useState } from "react";
import { Image as RNImage, Platform, Pressable, StyleSheet, Text as RNText, View } from "react-native";
import { keyValuePairs } from "../../shared/logic/content-model";
import { parseListRows } from "../../shared/logic/explain-logic";
import { resolveIconName } from "../../shared/logic/icons";
import { entityKind, imageRef, inlineFacts, sourceLinks } from "../../shared/logic/references-model";
import { finiteNumber, isNode, list, optionalText, text, tone, type Props } from "../../shared/logic/values";
import { InlineMarkdown, MarkdownText } from "../markdown";
import { ErrorLine, RenderNode } from "../node-renderer";
import { InTableContext, propsKey, toneColor, toneMutedColor, useUiRuntime, type ImageUrl } from "../runtime";
import { useItemFeedback } from "./feedback";

export function Text({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  const content = text(props.text);
  const t = tone(props.tone);
  const color = props.tone === "muted" ? theme.colors.foregroundMuted : t === "neutral" ? theme.colors.foreground : toneColor(theme, t);
  return <MarkdownText text={content} theme={theme} compact={compact} color={color} />;
}

export function Callout({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  const body = text(props.text);
  const title = optionalText(props.title);
  const t = tone(props.tone);

  return (
    <View
      style={{
        paddingHorizontal: 12,
        paddingVertical: 10,
        flexDirection: "row",
        gap: 8,
      }}
    >
      {t === "neutral" ? null : (
        <View style={{ paddingTop: 2 }}>
          <PaseoIcon name={CALLOUT_ICONS[t]} size={14} color={toneColor(theme, t)} />
        </View>
      )}
      <View style={{ flex: 1, gap: 4 }}>
        {title ? (
          <RNText style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
            {title}
          </RNText>
        ) : null}
        <MarkdownText text={body} theme={theme} compact={compact} />
      </View>
    </View>
  );
}

const CALLOUT_ICONS = { good: "CircleCheck", warn: "AlertTriangle", bad: "CircleX", info: "Info" } as const;

export function Draft({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  const toast = useToast();
  const [source, setSource] = useState(false);
  const body = text(props.markdown);
  const title = optionalText(props.title);
  const action=(label:string,onPress:()=>void,active=false)=><Ink theme={theme} label={label.toLowerCase()} onPress={onPress} selected={active}/>;
  return (
    <View
      style={{
        overflow: "hidden",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 10,
          paddingVertical: 6,
        }}
      >
        <RNText numberOfLines={1} style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 11.5 }}>
          {title ?? "Draft"}
        </RNText>
        {action("Source", () => setSource((value) => !value), source)}
        {action("Copy", () => {
          void copyText(body).then(
            () => toast.show("Copied", { variant: "success" }),
            () => toast.error("Could not copy"),
          );
        })}
      </View>
      <View style={{ padding: 10 }}>
        {source ? (
          <RNText selectable style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12, lineHeight: 18 }}>
            {body}
          </RNText>
        ) : (
          <MarkdownText text={body} theme={theme} compact={compact} />
        )}
      </View>
    </View>
  );
}

export function Metric({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const label = text(props.label);
  const value = text(props.value);
  const note = optionalText(props.note);
  const t = tone(props.tone);

  return (
    <View
      style={{
        gap: 3,
      }}
    >
      <RNText selectable style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>{label}</RNText>
      <RNText
        selectable
        style={{
          color: toneColor(theme, t),
          fontSize: 27, fontVariant:["tabular-nums"],
          fontWeight: "600",
        }}
      >
        {value}
      </RNText>
      {note ? (
        <RNText selectable style={{ color: toneMutedColor(theme, t), fontSize: 13 }}>{note}</RNText>
      ) : null}
    </View>
  );
}

export function Badge({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const inTable = useContext(InTableContext);
  const label = text(props.text);
  const t = tone(props.tone);
  const color = t === "neutral" ? theme.colors.foregroundMuted : toneColor(theme, t);

  return (
    <View
      style={{
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: inTable ? 6 : 8,
        paddingVertical: 2,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: t === "neutral" ? theme.colors.border : color,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <RNText style={{ color, fontSize: 11.5, fontWeight: "500" }}>{label}</RNText>
    </View>
  );
}

export function Icon({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const rawName = text(props.name);
  const resolved = resolveIconName(rawName) ?? rawName;
  const t = tone(props.tone);
  return <PaseoIcon name={resolved} size={16} color={toneColor(theme, t)} />;
}

export function KeyValue({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const pairs = keyValuePairs(props.pairs);
  if (pairs === null) return <ErrorLine message="KeyValue expects an object or [[key, value]] list" />;

  return (
    <View
      style={{
        overflow: "hidden",
      }}
    >
      {pairs.map(([k, v], idx) => (
        <View
          key={`${k}:${idx}`}
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
            borderTopColor: theme.colors.border,
          }}
        >
          <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 12.5, flexShrink: 0 }}>
            {k}
          </RNText>
          {isNode(v) ? (
            <RenderNode node={v} />
          ) : (
            <RNText
              selectable
              style={{ color: theme.colors.foreground, fontSize: 12.5, flex: 1, textAlign: "right" }}
            >
              {text(v)}
            </RNText>
          )}
        </View>
      ))}
    </View>
  );
}

export function LoadedImageView({
  src,
  alt,
  height = 200,
  zoomable = true,
}: {
  src: string;
  alt?: string | null;
  height?: number;
  /** Tapping opens the image full size; off where the image sits inside another tap target. */
  zoomable?: boolean;
}) {
  const { theme, loadImage } = useUiRuntime();
  const [state, setState] = useState<ImageUrl | null>(null);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setState(null);
    if (!loadImage || !src) return;
    let live = true;
    void loadImage(src).then((res) => {
      if (live) setState(res);
    });
    return () => {
      live = false;
    };
  }, [loadImage, src]);

  if (!src) return <ErrorLine message="Image src is empty" />;
  if (state === null) {
    return (
      <View
        style={{
          height,
          borderRadius: 8,
          backgroundColor: theme.colors.surface2,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Loading image…</RNText>
      </View>
    );
  }
  if (!state.ok) {
    return (
      <View
        style={{
          padding: 10,
        }}
      >
        <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {state.error} ({src})
        </RNText>
      </View>
    );
  }

  const picture = (frameHeight: number) => (
    <RNImage
      source={{ uri: state.url }}
      accessibilityLabel={alt ?? src}
      resizeMode="contain"
      style={{
        width: "100%",
        height: frameHeight,
        borderRadius: 8,
        backgroundColor: theme.colors.surface2,
      }}
    />
  );

  return (
    <View style={{ gap: 4 }}>
      {zoomable ? (
        <Pressable accessibilityRole="imagebutton" accessibilityLabel={`View ${alt ?? src} full size`} onPress={() => setZoomed(true)}>
          {picture(height)}
        </Pressable>
      ) : (
        picture(height)
      )}
      {alt ? (
        <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{alt}</RNText>
      ) : null}
      {zoomed ? <ImageLightbox uri={state.url} title={alt ?? src} onClose={() => setZoomed(false)} /> : null}
    </View>
  );
}

export function Image({ props }: { props: Props }) {
  const src = text(props.src);
  const alt = optionalText(props.alt);
  return <LoadedImageView src={src} alt={alt} height={220} />;
}

export function File({ props }: { props: Props }) {
  const { theme, openFile,readText,agentId,blockKey } = useUiRuntime();
  const filePath = text(props.path);
  const line = finiteNumber(props.line);
  const label = line !== null ? `${filePath}:${Math.round(line)}` : filePath;

  const onWeb = Platform.OS === "web";
  const chip = (
    <Pressable
      accessibilityRole="button"
      onPress={(event) => {
        // react-native-web stops click propagation in Pressable, so the anchor below never
        // sees the click: cancel its navigation here and open the file from here.
        if (onWeb) event.preventDefault();
        if (openFile) void openFile(filePath, line ?? undefined);
      }}
      style={{
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: theme.colors.surface2,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
      }}
    >
      <PaseoIcon name="FileText" size={13} color={theme.colors.accent} />
      <RNText selectable style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12 }}>
        {label}
      </RNText>
    </Pressable>
  );
  const file=workspaceLink(label,chip,()=>{if(openFile)void openFile(filePath,line??undefined)});
  if(agentId && Platform.OS==="web" && /[.](mp4|webm)$/i.test(filePath)) return <View>{file}<VideoFile key={JSON.stringify([agentId,filePath])} agentId={agentId} path={filePath}/></View>;
  if(!readText||!agentId||!/[.]html?$/i.test(filePath))return file;
  const scope=JSON.stringify([agentId,blockKey,filePath]);
  return <View>{file}<HtmlFile originalPath={filePath} key={scope} agentId={agentId} scope={scope} theme={theme} read={async()=>{const data=await readText(filePath,true);if(!data.ok)throw Error(data.error);return data.text}}/></View>;
}

export function Entity({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const [open, setOpen] = useState(false);
  const name = text(props.name);
  const kind = entityKind(props.kind);
  const note = optionalText(props.note);
  const url = optionalText(props.url);
  const imgRef = imageRef(text(props.image));
  const rawPairs = keyValuePairs(props.facts) ?? [];
  const previewFacts = inlineFacts(rawPairs, 4);

  return (
    <View
      style={{
        padding: 12,
        gap: 8,
      }}
    >
      {imgRef.kind === "load" ? <LoadedImageView src={imgRef.src} alt={name} height={140} /> : null}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <RNText selectable style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "600", flex: 1 }}>
          {name}
        </RNText>
        <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 11, textTransform: "uppercase" }}>
          {kind}
        </RNText>
      </View>
      {note ? <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 12.5 }}>{note}</RNText> : null}
      {previewFacts.length > 0 ? (
        <View style={{ gap: 4 }}>
          {previewFacts.map((fact, idx) => (
            <View key={idx} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{fact.label}</RNText>
              <RNText selectable style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }}>
                {fact.value}
              </RNText>
            </View>
          ))}
          {rawPairs.length > 4 ? (
            <Pressable onPress={() => setOpen(true)}>
              <RNText style={{ color: theme.colors.accent, fontSize: 12 }}>
                View all {rawPairs.length} facts
              </RNText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {url && /^https?:\/\//i.test(url) ? (
        <ExternalLink href={url}>
          <RNText style={{ color: theme.colors.accent, fontSize: 12 }}>{url}</RNText>
        </ExternalLink>
      ) : null}
      {open ? (
        <Modal title={name} open={open} onOpenChange={setOpen}>
          <Modal.Content>
            <View style={{ gap: 8 }}>
              {rawPairs.map(([label, val], idx) => (
                <View key={idx} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                  <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>{label}</RNText>
                  <RNText selectable style={{ color: theme.colors.foreground, fontSize: 13 }}>
                    {text(val)}
                  </RNText>
                </View>
              ))}
            </View>
          </Modal.Content>
        </Modal>
      ) : null}
    </View>
  );
}

export function Sources({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const links = sourceLinks(list(props.links));

  return (
    <View style={{ gap: 6 }}>
      {links.map((item, idx) =>
        item.ok ? (
          <View
            key={`${item.href}:${idx}`}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 8,
              gap: 2,
            }}
          >
            <ExternalLink href={item.href}>
              <RNText style={{ color: theme.colors.accent, fontSize: 13, fontWeight: "500" }}>
                [{item.number}] {item.title}
              </RNText>
            </ExternalLink>
            <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{item.domain}</RNText>
            {item.note ? (
              <RNText style={{ color: theme.colors.foreground, fontSize: 12 }}>{item.note}</RNText>
            ) : null}
          </View>
        ) : (
          <ErrorLine key={idx} message={item.error} />
        ),
      )}
    </View>
  );
}

export function List({ props }: { props: Props }) {
  const { theme, run } = useUiRuntime();
  const rows = parseListRows(props.items);
  const feedback = useItemFeedback(`list:${propsKey(props.items)}`, {
    comments: props.comments === true,
    editable: props.editable === true,
  });

  return (
    <View
      style={{
        overflow: "hidden",
      }}
    >
      {rows.map((item, idx) => {
        const iconName = item.icon ? resolveIconName(item.icon) ?? item.icon : null;
        const t = item.tone ?? "neutral";
        const original = { title: item.title, detail: item.detail ?? "" };
        const shown = feedback.fields(idx, original);
        const controls = feedback.controls(idx, `"${item.title}"`, original);
        const rowContent = (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 9,
              borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: theme.colors.border,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
              {iconName ? (
                <PaseoIcon name={iconName} size={15} color={toneColor(theme, t)} />
              ) : null}
              <View style={{ flex: 1, gap: 2 }}>
                <RNText style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "500" }}>
                  {shown.title}
                </RNText>
                {shown.detail ? (
                  <RNText style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                    <InlineMarkdown text={shown.detail} theme={theme} />
                  </RNText>
                ) : null}
              </View>
            </View>
            {item.value !== null ? (
              isNode(item.value) ? (
                <RenderNode node={item.value} />
              ) : (
                <RNText style={{ color: toneColor(theme, t), fontSize: 12.5, fontWeight: "500" }}>
                  {text(item.value)}
                </RNText>
              )
            ) : null}
          </View>
        );
        return (
          <View key={idx}>
            {item.actions.length > 0 ? (
              <Pressable accessibilityRole="button" onPress={() => void run(item.actions)}>
                {rowContent}
              </Pressable>
            ) : (
              rowContent
            )}
            {controls ? <View style={{ paddingHorizontal: 12, paddingBottom: 9 }}>{controls}</View> : null}
          </View>
        );
      })}
    </View>
  );
}

import { useRpc } from "@getpaseo/plugin/client";
import { loadVideoRpc } from "../../shared/rpc";
import { exceedsLimit, previewLimits } from "../../shared/preview-limits";

function VideoFile({agentId,path}: {agentId:string;path:string}) {
  const load = useRpc(loadVideoRpc);
  const {theme} = useUiRuntime();
  const [src,set] = useState("");
  const [busy,wait] = useState(false);
  const [failed,fail] = useState("");
  const player = React.useRef<any>(null);
  const mounted = React.useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [rate,speed] = useState(1);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  async function preview() {
    wait(true);
    fail("");
    try {
      const result = await load({agentId,path});
      if (!result.ok) { fail(exceedsLimit(result.error) ? "size" : "read"); return; }
      if (!mounted.current) return;
      const comma = result.dataUrl.indexOf(",");
      const binary = atob(result.dataUrl.slice(comma+1));
      const bytes = new Uint8Array(binary.length);
      for (let i=0; i<binary.length; i++) bytes[i] = binary.charCodeAt(i);
      // React Native declares a narrower constructor than the web player uses.
      const WebBlob = Blob as unknown as new(parts: Uint8Array[], options:{type:string}) => Blob;
      speed(1);
      set(URL.createObjectURL(new WebBlob([bytes], {type:/[.]mp4$/i.test(path) ? "video/mp4" : "video/webm"})));
    } catch {
      fail("read");
    } finally {
      wait(false);
    }
  }
  return <View>
    <Ink theme={theme} label={src ? "close video" : busy ? "loading…" : "preview video"}
      disabled={busy} onPress={() => {if(src){set("");fail("");}else void preview();}} />
    {src && !failed && React.createElement("video", {
      ref: player, src, controls:true, playsInline:true, preload:"metadata",
      style:{width:"100%",maxHeight:"65vh",background:"#111"},
      onError:(event:any)=>fail(event.currentTarget.error?.code===4 ? "unsupported" : "decode")
    })}
    {src && <View style={{flexDirection:"row",flexWrap:"wrap"}}>
      {React.createElement("a",{href:src,target:"_blank",rel:"noopener noreferrer",style:{color:theme.colors.accent,padding:12}},"open video")}
      {!failed && [0.5,1,1.5,2].map(value=><Ink key={value} theme={theme} selected={rate===value} label={value+"×"}
        onPress={()=>{player.current.playbackRate=value;speed(value)}}/>)}
    </View>}
    {!!failed && <RNText accessibilityRole="alert" selectable style={{color:theme.colors.foreground}}>{{
      size:`Things left as they were\nThis video exceeds the ${previewLimits.video/1048576} MiB wayfinder limit. Open the original from its folder.\nWF-VIDEO-SIZE`,
      read:"Things I could not read\nwayfinder left the video unopened. Check its folder and retry.\nWF-VIDEO-READ",
      unsupported:"Things this player cannot play\nThe wayfinder player rejected this source. Save the original for another player.\nWF-VIDEO-FORMAT",
      decode:"Things that stopped\nThe wayfinder player reported a playback error. Save the original for another player.\nWF-VIDEO-PLAYBACK",
    }[failed]}</RNText>}
    {!!src && !!failed && React.createElement("a",{href:src,download:/[.]mp4$/i.test(path)?"original.mp4":"original.webm",style:{color:theme.colors.accent,padding:12}},"save original video")}
  </View>
}
