import React, { useContext, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { finiteNumber, list, nodes, optionalText, text, type Props } from "../../shared/logic/values";
import { lanes } from "../../shared/logic/fit";
import { isButtonLike, RenderNode, RenderNodes } from "../node-renderer";
import { CardDepthContext, propsKey, usePersistedState, useUiRuntime } from "../runtime";
import { Actions, Ink } from "../ink";

export function Card({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const depth = useContext(CardDepthContext);
  const title = optionalText(props.title);
  return (
    <CardDepthContext.Provider value={depth + 1}>
      <View style={{ gap: depth ? 9 : 14, paddingVertical: depth ? 2 : 6 }}>
        {title?.trim() ? (
          <Text
            selectable
            accessibilityRole="header"
            style={{
              color: theme.colors.foreground,
              fontSize: depth ? 16 : 21,
              lineHeight: depth ? 22 : 27,
              fontWeight: "600",
            }}
          >
            {title}
          </Text>
        ) : null}
        <RenderNodes nodes={nodes(props.children)} />
      </View>
    </CardDepthContext.Provider>
  );
}

function Flow({ props, grid = false }: { props: Props; grid?: boolean }) {
  const children = nodes(props.children);
  const [width, measure] = useState(0);
  const { fontScale } = useWindowDimensions();
  const gap = 16;
  const limit = grid ? Math.min(4, Math.round(finiteNumber(props.columns) ?? 2)) : children.length;
  const floor =
    finiteNumber(props.minWidth) ??
    Math.max(
      112,
      ...children.map((n) =>
        n.type === "Metric"
          ? Math.min(240, Math.max(112, text(n.props.value).length * 16))
          : n.type === "Slider" || n.type === "Chart" || n.type === "Table"
            ? 252
            : 164,
      ),
    );
  const cols = lanes(width, floor, limit, gap, fontScale);
  if (!grid && children.length && children.every(isButtonLike)) return <RenderNodes nodes={children} />;
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ flexDirection: "row", flexWrap: "wrap", gap }}
    >
      {children.map((child, i) => (
        <View
          key={child.key + ":" + i}
          style={{
            width: cols === 1 ? "100%" : Math.floor((width - gap * (cols - 1)) / cols),
            minWidth: 0,
          }}
        >
          <RenderNode node={child} />
        </View>
      ))}
    </View>
  );
}
export function Row({ props }: { props: Props }) {
  return <Flow props={props} />;
}
export function Grid({ props }: { props: Props }) {
  return <Flow props={props} grid />;
}
export function Stack({ props }: { props: Props }) {
  return (
    <View style={{ gap: 12 }}>
      <RenderNodes nodes={nodes(props.children)} />
    </View>
  );
}
export function Tabs({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const labels = list(props.labels).map((l) => text(l));
  const children = nodes(props.children);
  const [selected, set] = usePersistedState<number>("tabs:" + propsKey(labels), 0, (v) =>
    typeof v === "number" && v >= 0 && v < labels.length ? v : null,
  );
  const index = Math.min(selected, Math.max(0, labels.length - 1));
  const child = children[index];
  return (
    <View style={{ gap: 6 }}>
      <Actions>
        {labels.map((label, i) => (
          <Ink key={i} theme={theme} label={label} role="tab" selected={i === index} onPress={() => set(i)} />
        ))}
      </Actions>
      {child ? <RenderNode key={index} node={child} /> : null}
    </View>
  );
}
export function Details({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const title = text(props.title);
  const [open, set] = usePersistedState("details:" + propsKey(title), props.open === true, (v) =>
    typeof v === "boolean" ? v : null,
  );
  return (
    <View style={{ gap: 6 }}>
      <Actions>
        <Ink
          theme={theme}
          expanded={open}
          label={(open ? "hide " : "show ") + title}
          onPress={() => set(!open)}
        />
      </Actions>
      {open ? <RenderNodes nodes={nodes(props.children)} /> : null}
    </View>
  );
}
export function Divider() {
  return <View style={{ height: 10 }} />;
}
export function Carousel({ props }: { props: Props }) {
  const [width, set] = useState(0);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(e) => set(e.nativeEvent.layout.width)}
    >
      <View style={{ flexDirection: "row", gap: 22 }}>
        {nodes(props.children).map((n, i) => (
          <View key={n.key + ":" + i} style={{ width: Math.min(340, Math.max(140, width - 40)) }}>
            <RenderNode node={n} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
