import { NumberField } from "../number";
import { Ink, Actions } from "../ink";
import { Icon, TextInput } from "@getpaseo/plugin/client/react-native";
import { InlineMarkdown } from "../markdown";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { formMessage } from "../../shared/core/form";
import type { Action, Scalar, UiNode, Value } from "../../shared/core/types";
import {
  blankRow,
  cardOptions,
  followUpPrompts,
  parseNumberInput,
  sameColor,
  setCell,
  swatchColors,
  tableColumns,
  tableRows,
  togglePick,
} from "../../shared/logic/choose-logic";
import { addItem, itemText, radioOptions } from "../../shared/logic/fieldLogic";
import { resolveIconName } from "../../shared/logic/icons";
import { buttonSendState } from "../../shared/logic/button-state";
import {
  finiteNumber,
  formatNumber,
  isAction,
  isBinding,
  isScalar,
  list,
  nodes,
  optionalText,
  text,
  type Props,
} from "../../shared/logic/values";
import { ErrorLine, RenderNodes, type GroupedButton } from "../node-renderer";
import { DISMISSED_ANSWER } from "../../shared/logic/answer";
import { propsKey, useUiRuntime } from "../runtime";
import { useItemFeedback } from "./feedback";
import { LoadedImageView } from "./content";

function FieldLabel({ label, value }: { label: string | null; value?: string }) {
  const { theme } = useUiRuntime();
  if (!label && !value) return null;
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
      {label ? (
        <Text style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "500" }}>{label}</Text>
      ) : (
        <View />
      )}
      {value !== undefined ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" }}>
          {value}
        </Text>
      ) : null}
    </View>
  );
}

export function Slider({ props }: { props: Props }) {
  return <NumberField props={props} slider />;
}
export function Stepper({ props }: { props: Props }) {
  return <NumberField props={props} />;
}

export function Toggle({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  if (!binding) return <ErrorLine message="Toggle expects a $state binding" />;
  const checked = Boolean(binding.value);
  const label = text(props.label);

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked }}
      aria-checked={checked}
      onPress={() => setValue(binding.name, !checked)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        paddingVertical: 4,
      }}
    >
      <Text style={{ color: theme.colors.foreground, fontSize: 13, flex: 1 }}>{label}</Text>
      <View
        style={{
          width: 40,
          height: 22,
          borderRadius: 11,
          backgroundColor: checked ? theme.colors.accent : theme.colors.surface2,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: checked ? theme.colors.accent : theme.colors.border,
          padding: 2,
          justifyContent: "center",
          alignItems: checked ? "flex-end" : "flex-start",
        }}
      >
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: checked ? theme.colors.accentForeground : theme.colors.foregroundMuted,
          }}
        />
      </View>
    </Pressable>
  );
}

export function Choice({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  if (!binding) return <ErrorLine message="Choice expects a $state binding" />;
  const options = list(props.options).filter(isScalar);
  const label = optionalText(props.label);

  return (
    <View>
      <FieldLabel label={label} />
      <Actions>
        {options.map((opt, i) => (
          <Ink
            key={i}
            theme={theme}
            label={itemText(opt)}
            selected={binding.value === opt}
            onPress={() => setValue(binding.name, opt)}
          />
        ))}
      </Actions>
    </View>
  );
}

export function Radio({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  if (!binding) return <ErrorLine message="Radio expects a $state binding" />;
  const options = radioOptions(props.options);
  const label = optionalText(props.label);

  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={label} />
      <View style={{ gap: 6 }}>
        {options.map((opt, idx) => {
          const active = binding.value === opt.value;
          return (
            <Pressable
              key={idx}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => setValue(binding.name, opt.value)}
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 10,
                padding: 10,
              }}
            >
              <View
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: 8,
                  borderWidth: 1.5,
                  borderColor: active ? theme.colors.accent : theme.colors.foregroundMuted,
                  alignItems: "center",
                  justifyContent: "center",
                  marginTop: 2,
                }}
              >
                {active ? (
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: theme.colors.accent,
                    }}
                  />
                ) : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "500" }}>
                  {itemText(opt.value)}
                </Text>
                {opt.detail ? (
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                    <InlineMarkdown text={opt.detail} theme={theme} />
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Select({ props }: { props: Props }) {
  return <Choice props={props} />;
}

export function Checklist({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  if (!binding) return <ErrorLine message="Checklist expects a $state binding" />;
  const picked = Array.isArray(binding.value) ? binding.value : [];
  const options = list(props.options).filter(isScalar);
  const label = optionalText(props.label);

  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={label} />
      <View style={{ gap: 6 }}>
        {options.map((opt, idx) => {
          const checked = picked.includes(opt);
          return (
            <Pressable
              key={idx}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              onPress={() => setValue(binding.name, togglePick(picked, opt, options))}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingHorizontal: 10,
                paddingVertical: 8,
              }}
            >
              <CheckBox checked={checked} />
              <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{itemText(opt)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ListEditor({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  const [draft, setDraft] = useState("");
  if (!binding) return <ErrorLine message="ListEditor expects a $state binding" />;
  const items = Array.isArray(binding.value) ? binding.value : [];
  const label = optionalText(props.label);
  const placeholder = optionalText(props.placeholder) ?? "Add item…";

  const add = () => {
    const next = addItem(items, draft);
    if (next) {
      setValue(binding.name, next);
      setDraft("");
    }
  };

  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={label} />
      <View style={{ gap: 4 }}>
        {items.map((item, idx) => (
          <View
            key={idx}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 6,
              backgroundColor: theme.colors.surface2,
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 12.5 }}>{itemText(item)}</Text>
            <Pressable
              onPress={() =>
                setValue(
                  binding.name,
                  items.filter((_, i) => i !== idx),
                )
              }
            >
              <Icon name="X" size={13} color={theme.colors.foregroundMuted} />
            </Pressable>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.foregroundMuted}
          onSubmitEditing={add}
          style={{
            flex: 1,
            color: theme.colors.foreground,
            paddingHorizontal: 10,
            paddingVertical: 6,
            fontSize: 13,
          }}
        />
        <Pressable
          onPress={add}
          style={{
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 6,
            backgroundColor: theme.colors.accent,
            justifyContent: "center",
          }}
        >
          <Text style={{ color: theme.colors.accentForeground, fontSize: 12.5, fontWeight: "600" }}>Add</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function Input({ props }: { props: Props }) {
  return <Write props={props} />;
}
export function TextArea({ props }: { props: Props }) {
  return <Write props={props} multiline />;
}
function Write({ props, multiline = false }: { props: Props; multiline?: boolean }) {
  const { theme, setValue } = useUiRuntime();
  const [focus, setFocus] = useState(false);
  const b = props.value;
  if (!isBinding(b)) return <ErrorLine message="Expected a text binding" />;
  const label = optionalText(props.label);
  return (
    <View>
      <FieldLabel label={label} />
      <TextInput
        multiline={multiline}
        accessibilityLabel={label ?? b.name}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        value={text(b.value)}
        placeholder={optionalText(props.placeholder) ?? "write here"}
        placeholderTextColor={theme.colors.foregroundMuted}
        onChangeText={(next) => setValue(b.name, next)}
        style={{
          minHeight: multiline ? 84 : 44,
          fontSize: 16,
          color: focus ? theme.colors.accent : theme.colors.foreground,
          textAlignVertical: multiline ? "top" : "center",
          paddingVertical: 8,
        }}
      />
    </View>
  );
}

export function DateInput({ props }: { props: Props }) {
  return <Input props={{ ...props, placeholder: "YYYY-MM-DD" }} />;
}

export function Rating({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  if (!binding) return <ErrorLine message="Rating expects a $state binding" />;
  const max = Math.max(1, Math.min(10, Math.round(finiteNumber(props.max) ?? 5)));
  const current = Math.round(finiteNumber(binding.value) ?? 0);
  const label = optionalText(props.label);

  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={label} value={current > 0 ? `${current}/${max}` : undefined} />
      <View style={{ flexDirection: "row", gap: 6 }}>
        {Array.from({ length: max }, (_, idx) => {
          const star = idx + 1;
          const active = star <= current;
          return (
            <Pressable
              key={star}
              onPress={() => setValue(binding.name, star === current ? 0 : star)}
              accessibilityLabel={`${star} of ${max}`}
              style={{ padding: 3 }}
            >
              <Icon name="Star" size={18} color={active ? theme.colors.accent : theme.colors.foregroundMuted} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function OptionCards({ props }: { props: Props }) {
  const { theme, compact, setValue } = useUiRuntime();
  const feedback = useItemFeedback(`options:${propsKey(props.options)}`, {
    comments: props.comments === true,
    editable: false,
  });
  const binding = isBinding(props.value) ? props.value : null;
  if (!binding) return <ErrorLine message="OptionCards expects a $state binding" />;
  const options = cardOptions(props.options);
  if (!options) return <ErrorLine message="OptionCards expects a list of options" />;
  const label = optionalText(props.label);
  const isMulti = Array.isArray(binding.value);
  const pickedList = isMulti ? (binding.value as readonly Value[]) : [];
  const allValues = options.map((o) => o.value);

  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={label} />
      <View style={{ flexDirection: compact ? "column" : "row", flexWrap: "wrap", gap: 8 }}>
        {options.map((opt, idx) => {
          const selected = isMulti ? pickedList.includes(opt.value) : binding.value === opt.value;
          const iconName = opt.icon ? (resolveIconName(opt.icon) ?? opt.icon) : null;
          return (
            <View
              key={idx}
              style={{
                flex: compact ? undefined : 1,
                minWidth: 150,
                borderRadius: 10,
                borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                borderColor: selected ? theme.colors.foregroundMuted : theme.colors.border,
                backgroundColor: theme.colors.surface2,
                padding: 10,
                gap: 6,
              }}
            >
              <Pressable
                accessibilityRole={isMulti ? "checkbox" : "radio"}
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  if (isMulti) {
                    setValue(binding.name, togglePick(pickedList, opt.value, allValues));
                  } else {
                    setValue(binding.name, opt.value);
                  }
                }}
                style={{ gap: 6 }}
              >
                {opt.image ? (
                  <LoadedImageView src={opt.image} alt={opt.title} height={100} zoomable={false} />
                ) : null}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  {iconName ? <Icon name={iconName} size={15} color={theme.colors.accent} /> : null}
                  <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600", flex: 1 }}>
                    {opt.title}
                  </Text>
                </View>
                {opt.detail ? (
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                    <InlineMarkdown text={opt.detail} theme={theme} />
                  </Text>
                ) : null}
              </Pressable>
              {feedback.controls(idx, `option "${opt.title}"`, {})}
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function Swatches({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  const parsed = swatchColors(props.colors, (c) => /^#([0-9a-f]{3,8})$|^(rgb|hsl|oklch|[a-z]+)$/i.test(c));
  if (!parsed) return <ErrorLine message="Swatches expects a list of colors" />;
  const label = optionalText(props.label);

  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={label} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {parsed.colors.map((swatch, idx) => {
          const active = binding ? sameColor(binding.value, swatch.value) : false;
          return (
            <Pressable
              key={idx}
              onPress={() => {
                if (binding) setValue(binding.name, swatch.value);
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 8,
                paddingVertical: 5,
                borderRadius: 8,
                borderWidth: active ? 1.5 : StyleSheet.hairlineWidth,
                borderColor: active ? theme.colors.foregroundMuted : theme.colors.border,
                backgroundColor: theme.colors.surface2,
              }}
            >
              <View
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  backgroundColor: swatch.value,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: theme.colors.border,
                }}
              />
              <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>
                {swatch.name ?? swatch.value}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function EditableTable({ props }: { props: Props }) {
  const { theme, setValue } = useUiRuntime();
  const binding = isBinding(props.value) ? props.value : null;
  if (!binding) return <ErrorLine message="EditableTable expects a $state binding" />;
  const rows = tableRows(binding.value);
  if (rows === null) return <ErrorLine message="EditableTable state must be a list of objects" />;
  const columns = tableColumns(props.columns, rows);
  const label = optionalText(props.label);

  return (
    <View style={{ gap: 6 }}>
      <FieldLabel label={label} />
      <ScrollView horizontal>
        <View
          style={{
            overflow: "hidden",
            minWidth: "100%",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              backgroundColor: theme.colors.surface2,
            }}
          >
            {columns.map((col) => (
              <View key={col.key} style={{ width: 130, paddingHorizontal: 8, paddingVertical: 6 }}>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                  {col.label}
                </Text>
              </View>
            ))}
            <View style={{ width: 36 }} />
          </View>
          {rows.map((row, rIdx) => (
            <View
              key={rIdx}
              style={{
                flexDirection: "row",
                alignItems: "center",
                borderTopWidth: rIdx === 0 ? 0 : StyleSheet.hairlineWidth,
                borderTopColor: theme.colors.border,
              }}
            >
              {columns.map((col) => {
                const cellVal = row[col.key] ?? null;
                if (col.type === "boolean") {
                  return (
                    <Pressable
                      key={col.key}
                      onPress={() => setValue(binding.name, setCell(rows, rIdx, col.key, !cellVal))}
                      style={{ width: 130, paddingHorizontal: 8, paddingVertical: 6 }}
                    >
                      <CheckBox checked={Boolean(cellVal)} />
                    </Pressable>
                  );
                }
                return (
                  <View key={col.key} style={{ width: 130, paddingHorizontal: 6, paddingVertical: 4 }}>
                    <TextInput
                      defaultValue={cellVal === null ? "" : String(cellVal)}
                      onChangeText={(txt) => {
                        if (col.type === "number") {
                          const parsed = parseNumberInput(txt);
                          if (parsed !== undefined) {
                            setValue(binding.name, setCell(rows, rIdx, col.key, parsed));
                          }
                        } else {
                          setValue(binding.name, setCell(rows, rIdx, col.key, txt));
                        }
                      }}
                      style={{
                        color: theme.colors.foreground,
                        fontSize: 12.5,
                        paddingHorizontal: 6,
                        paddingVertical: 4,
                        borderRadius: 4,
                        backgroundColor: theme.colors.surface2,
                      }}
                    />
                  </View>
                );
              })}
              <Pressable
                onPress={() =>
                  setValue(
                    binding.name,
                    rows.filter((_, i) => i !== rIdx),
                  )
                }
                style={{ width: 36, alignItems: "center", justifyContent: "center" }}
              >
                <Icon name="Trash2" size={13} color={theme.colors.foregroundMuted} />
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>
      <Pressable
        onPress={() => setValue(binding.name, [...rows, blankRow(columns)])}
        style={{
          alignSelf: "flex-start",
          paddingHorizontal: 10,
          paddingVertical: 5,
          borderRadius: 6,
          backgroundColor: theme.colors.surface2,
        }}
      >
        <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>+ Add row</Text>
      </Pressable>
    </View>
  );
}

export function Button({ props }: { props: Props }) {
  const { theme, run, queued, answer, superseded } = useUiRuntime();
  const label = text(props.label);
  const variant = text(props.variant) || "secondary";
  const rawIcon = optionalText(props.icon);
  const iconName = rawIcon ? (resolveIconName(rawIcon) ?? rawIcon) : null;
  const actions: Action[] = Array.isArray(props.action)
    ? props.action.filter(isAction)
    : isAction(props.action)
      ? [props.action]
      : [{ kind: "action", type: "send", text: label }];
  // A button whose actions only queue shows as pressed while its text is in the reply.
  const queueTexts = actions.flatMap((action) => (action.type === "queue" ? [action.text] : []));
  const isQueued = queueTexts.length > 0 && queueTexts.every((t) => queued(`queue:${t}`) !== null);
  // Once the block has replied, its Send buttons stop being pressable: the one that went out
  // shows a check, the others dim, so a handled card doesn't read as still waiting.
  const sendState = buttonSendState(actions, answer, superseded);
  const isChosen = sendState === "chosen";
  const isDone = sendState !== "open";

  return (
    <Ink
      theme={theme}
      label={label}
      selected={isQueued || isChosen}
      disabled={isDone}
      color={variant === "destructive" ? theme.colors.statusDanger : theme.colors.foreground}
      primary={variant === "primary"}
      onPress={() => void run(actions)}
      prefix={
        isChosen || isQueued ? (
          <Icon name="Check" size={14} color={theme.colors.accent} />
        ) : iconName ? (
          <Icon name={iconName} size={14} color={theme.colors.foreground} />
        ) : null
      }
    />
  );
}

export function ButtonGroup({ buttons }: { buttons: readonly GroupedButton[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      {buttons.map((b) => (
        <React.Fragment key={b.key}>{b.element}</React.Fragment>
      ))}
    </View>
  );
}

export function Form({ props }: { props: Props }) {
  const { theme, run, answer, dismiss } = useUiRuntime();
  const children = nodes(props.children);
  const submitLabel = optionalText(props.submit) ?? "submit";
  const formNode: UiNode = { kind: "node", type: "Form", key: "form", props };

  return (
    <View style={{ gap: 10 }}>
      <RenderNodes nodes={children} />
      {answer ? (
        <Text style={{ color: theme.colors.foregroundMuted }}>
          {answer === DISMISSED_ANSWER ? "dismissed" : "submitted"}
        </Text>
      ) : (
        <Actions>
          <Ink
            theme={theme}
            label={submitLabel}
            primary
            onPress={() => {
              const msg = formMessage(formNode);
              if (msg.trim()) void run([{ kind: "action", type: "send", text: msg }]);
            }}
          />
          <Ink theme={theme} label="dismiss" onPress={dismiss} />
        </Actions>
      )}
    </View>
  );
}

export function FollowUps({ props }: { props: Props }) {
  const { theme, run } = useUiRuntime();
  const prompts = followUpPrompts(props.prompts);

  return (
    <Actions>
      {prompts.map((prompt, i) => (
        <Ink
          key={i}
          theme={theme}
          label={prompt}
          onPress={() => void run([{ kind: "action", type: "send", text: prompt }])}
        />
      ))}
    </Actions>
  );
}

/** A real checkbox: the box alone shows the state, so rows around it keep neutral borders. */
export function CheckBox({ checked }: { checked: boolean }) {
  const { theme } = useUiRuntime();
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: checked ? theme.colors.accent : theme.colors.foregroundMuted,
        backgroundColor: checked ? theme.colors.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {checked ? <Icon name="Check" size={11} color={theme.colors.accentForeground} /> : null}
    </View>
  );
}
