import type { InputRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useModuleKeyboard, useModuleSize } from "../../app/modules/hooks";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ModuleProps } from "../../app/modules/types";
import { theme } from "../../app/theme";
import { copyText } from "../../services/clipboard/clipboard";
import { openExternal } from "../../services/integrations/exec";
import { detectAccounts, sampleAiInventory, type AiInventory } from "../../services/profile/detect";
import {
  ACCOUNT_CATEGORIES,
  accountSearchText,
  createProfileAccount,
  isDetected,
  loadProfileState,
  profileStorePath,
  saveProfileState,
  type AccountCategory,
  type AccountScope,
  type ProfileAccount,
  type ProfileSettings,
  type ProfileState,
} from "../../services/profile/profile-store";

type Section = "accounts" | "ai" | "settings";
type Mode = "browse" | "form";
type FormFocus = "name" | "provider" | "handle" | "url" | "note" | "scope" | "category" | "favorite" | "save";
type SettingKey = keyof Omit<ProfileSettings, "defaultScope"> | "defaultScope";

interface FormDraft {
  name: string;
  provider: string;
  handle: string;
  url: string;
  note: string;
  category: AccountCategory;
  scope: AccountScope;
  favorite: boolean;
}

const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: "accounts", label: "Accounts" },
  { id: "ai", label: "AI Models" },
  { id: "settings", label: "Settings" },
];

const FORM_FIELDS: FormFocus[] = ["name", "provider", "handle", "url", "note", "scope", "category", "favorite", "save"];

const SETTINGS_ROWS: Array<{ key: SettingKey; label: string; detail: string }> = [
  { key: "detectGit", label: "Detect git identity", detail: "global user.name and user.email" },
  { key: "detectGithub", label: "Detect GitHub CLI", detail: "accounts from `gh auth status`" },
  { key: "detectThunderbird", label: "Detect Thunderbird mail", detail: "email identities from local profiles" },
  { key: "detectOllama", label: "Detect Ollama models", detail: "local models reported by `ollama list`" },
  { key: "detectProviders", label: "Check AI provider keys", detail: "environment names only; never values" },
  { key: "defaultScope", label: "Default scope for new accounts", detail: "local or remote" },
];

const EMPTY_AI: AiInventory = { models: [], providers: [], ollamaAvailable: false };

function emptyDraft(scope: AccountScope): FormDraft {
  return { name: "", provider: "", handle: "", url: "", note: "", category: "other", scope, favorite: false };
}

function draftFor(account: ProfileAccount): FormDraft {
  return {
    name: account.name,
    provider: account.provider,
    handle: account.handle,
    url: account.url,
    note: account.note,
    category: account.category,
    scope: account.scope,
    favorite: account.favorite,
  };
}

function sourceLabel(account: ProfileAccount): string {
  if (account.source === "manual") return "manual";
  if (account.source === "github") return "detected · gh";
  if (account.source === "thunderbird") return "detected · mail";
  return "detected · git";
}

function scopeColor(scope: AccountScope): string {
  return scope === "remote" ? theme.accent : theme.muted;
}

function clip(value: string, max: number): string {
  if (max <= 1) return "…";
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function accountUrl(account: ProfileAccount): string {
  if (account.url) return account.url;
  if (account.category === "email" && account.handle.includes("@")) return `mailto:${account.handle}`;
  return "";
}

/**
 * Native module: a local identity inventory. Account records are metadata only;
 * detected sources are read-only and no password, OAuth token or API key value
 * is ever read, displayed or stored.
 */
export function ProfileView({ active, onNotice, onHelp }: ModuleProps) {
  const { width } = useModuleSize(active);
  const renderer = useRenderer();
  const [state, setState] = useState<ProfileState>(() => loadProfileState());
  const [detected, setDetected] = useState<ProfileAccount[]>([]);
  const [ai, setAi] = useState<AiInventory>(EMPTY_AI);
  const [section, setSection] = useState<Section>("accounts");
  const [mode, setMode] = useState<Mode>("browse");
  const [query, setQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(false);
  const [selected, setSelected] = useState(0);
  const [settingsIndex, setSettingsIndex] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<FormDraft>(() => emptyDraft("local"));
  const [formFocus, setFormFocus] = useState<FormFocus>("name");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<InputRenderable | null>(null);
  const listRef = useRef<ScrollBoxRenderable | null>(null);
  const nameRef = useRef<InputRenderable | null>(null);
  const providerRef = useRef<InputRenderable | null>(null);
  const handleRef = useRef<InputRenderable | null>(null);
  const urlRef = useRef<InputRenderable | null>(null);
  const noteRef = useRef<InputRenderable | null>(null);

  const wide = width >= 80;

  const refresh = useCallback(() => {
    const loaded = loadProfileState();
    setState(loaded);
    setDetected(detectAccounts(loaded.settings));
    setAi(sampleAiInventory(loaded.settings));
  }, []);

  useEffect(() => {
    if (active) {
      refresh();
      return;
    }
    setSearchFocus(false);
    searchRef.current?.blur();
    nameRef.current?.blur();
    providerRef.current?.blur();
    handleRef.current?.blur();
    urlRef.current?.blur();
    noteRef.current?.blur();
  }, [active, refresh]);

  useEffect(() => {
    if (!active) return;
    if (searchFocus) searchRef.current?.focus();
    else searchRef.current?.blur();
  }, [active, searchFocus]);

  useEffect(() => {
    const all = [nameRef.current, providerRef.current, handleRef.current, urlRef.current, noteRef.current];
    for (const entry of all) entry?.blur();
    if (!active || mode !== "form") return;
    const refs: Partial<Record<FormFocus, InputRenderable | null>> = {
      name: nameRef.current,
      provider: providerRef.current,
      handle: handleRef.current,
      url: urlRef.current,
      note: noteRef.current,
    };
    refs[formFocus]?.focus();
  }, [active, formFocus, mode]);

  const manualAccounts = state.accounts;
  const allAccounts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (account: ProfileAccount) => !needle || accountSearchText(account).includes(needle);
    const local = [...manualAccounts, ...detected]
      .filter((account) => account.scope === "local" && matches(account))
      .sort((left, right) => Number(right.favorite) - Number(left.favorite) || left.name.localeCompare(right.name));
    const remote = [...manualAccounts, ...detected]
      .filter((account) => account.scope === "remote" && matches(account))
      .sort((left, right) => Number(right.favorite) - Number(left.favorite) || left.name.localeCompare(right.name));
    return { local, remote, ordered: [...local, ...remote] };
  }, [detected, manualAccounts, query]);

  const selectedAccount = allAccounts.ordered[selected] ?? null;
  const selectedSettings = SETTINGS_ROWS[Math.min(settingsIndex, SETTINGS_ROWS.length - 1)]!;
  const storage = profileStorePath();

  useEffect(() => {
    setSelected((index) => Math.min(index, Math.max(0, allAccounts.ordered.length - 1)));
  }, [allAccounts.ordered.length]);

  useEffect(() => {
    if (!active || !selectedAccount) return;
    listRef.current?.scrollChildIntoView(`profile-account-${selected}`, { align: "nearest" });
  }, [active, selected, selectedAccount]);

  const persist = useCallback(
    (next: ProfileState): boolean => {
      try {
        saveProfileState(next);
        setState(next);
        return true;
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setError(`Could not save profile: ${message}`);
        onNotice("Could not save profile data");
        return false;
      }
    },
    [onNotice],
  );

  const saveSettings = useCallback(
    (patch: Partial<ProfileSettings>) => {
      const next = { ...state, settings: { ...state.settings, ...patch } };
      if (!persist(next)) return;
      setDetected(detectAccounts(next.settings));
      setAi(sampleAiInventory(next.settings));
    },
    [persist, state],
  );

  const chooseSection = useCallback((next: Section) => {
    setSection(next);
    setMode("browse");
    setQuery("");
    setSearchFocus(false);
    setError(null);
    setDeleteId(null);
  }, []);

  const openNew = useCallback(() => {
    setMode("form");
    setEditingId(null);
    setDraft(emptyDraft(state.settings.defaultScope));
    setFormFocus("name");
    setError(null);
  }, [state.settings.defaultScope]);

  const openEdit = useCallback(() => {
    if (!selectedAccount) return;
    if (isDetected(selectedAccount)) {
      onNotice("Detected accounts are read-only. Add a manual account to edit it.");
      return;
    }
    setMode("form");
    setEditingId(selectedAccount.id);
    setDraft(draftFor(selectedAccount));
    setFormFocus("name");
    setError(null);
  }, [onNotice, selectedAccount]);

  const saveForm = useCallback(() => {
    const current: FormDraft = {
      ...draft,
      name: nameRef.current?.value ?? draft.name,
      provider: providerRef.current?.value ?? draft.provider,
      handle: handleRef.current?.value ?? draft.handle,
      url: urlRef.current?.value ?? draft.url,
      note: noteRef.current?.value ?? draft.note,
    };
    const name = current.name.trim();
    if (!name) {
      setError("Give the account a name.");
      setFormFocus("name");
      return;
    }
    const input = {
      name,
      provider: current.provider.trim() || "Other",
      handle: current.handle.trim(),
      category: current.category,
      scope: current.scope,
      url: current.url.trim(),
      note: current.note.trim(),
      favorite: current.favorite,
    };
    const existing = editingId ? state.accounts.find((account) => account.id === editingId) : null;
    const accounts = existing
      ? state.accounts.map((account) => (account.id === existing.id ? { ...account, ...input } : account))
      : [...state.accounts, createProfileAccount(input)];
    if (!persist({ ...state, accounts })) return;
    setMode("browse");
    setEditingId(null);
    setError(null);
    setQuery("");
    onNotice(existing ? "Account updated" : "Account added");
  }, [draft, editingId, onNotice, persist, state]);

  const removeSelected = useCallback(() => {
    if (!selectedAccount) return;
    if (isDetected(selectedAccount)) {
      onNotice("Detected accounts are read-only.");
      return;
    }
    setDeleteId(selectedAccount.id);
  }, [onNotice, selectedAccount]);

  const confirmDelete = useCallback(() => {
    if (!deleteId) return;
    const accounts = state.accounts.filter((account) => account.id !== deleteId);
    if (!persist({ ...state, accounts })) return;
    setDeleteId(null);
    setSelected(0);
    onNotice("Account deleted");
  }, [deleteId, onNotice, persist, state]);

  const toggleFavorite = useCallback(() => {
    if (!selectedAccount) return;
    if (isDetected(selectedAccount)) {
      onNotice("Detected accounts are read-only.");
      return;
    }
    const accounts = state.accounts.map((account) =>
      account.id === selectedAccount.id ? { ...account, favorite: !account.favorite } : account,
    );
    if (persist({ ...state, accounts })) onNotice(selectedAccount.favorite ? "Removed from favorites" : "Added to favorites");
  }, [onNotice, persist, selectedAccount, state]);

  const openSelected = useCallback(() => {
    if (!selectedAccount) return;
    const target = accountUrl(selectedAccount);
    if (!target) {
      onNotice("This account has no URL or email address to open");
      return;
    }
    if (openExternal(target)) onNotice(`Opened ${target}`);
    else onNotice(`Could not open ${target}`);
  }, [onNotice, selectedAccount]);

  const copySelected = useCallback(() => {
    if (!selectedAccount?.handle) {
      onNotice("This account has no handle to copy");
      return;
    }
    void copyText(renderer, selectedAccount.handle).then((result) => {
      onNotice(result === "failed" ? "Copy failed" : `Copied ${selectedAccount.handle}`);
    });
  }, [onNotice, renderer, selectedAccount]);

  const advanceForm = useCallback(
    (delta: number) => {
      const index = FORM_FIELDS.indexOf(formFocus);
      const next = (index + delta + FORM_FIELDS.length) % FORM_FIELDS.length;
      setFormFocus(FORM_FIELDS[next]!);
    },
    [formFocus],
  );


  const activateFormField = useCallback(() => {
    if (formFocus === "save") {
      saveForm();
      return;
    }
    if (formFocus === "favorite") {
      setDraft((value) => ({ ...value, favorite: !value.favorite }));
      return;
    }
    if (formFocus === "scope") {
      setDraft((value) => ({ ...value, scope: value.scope === "local" ? "remote" : "local" }));
      return;
    }
    if (formFocus === "category") {
      const index = ACCOUNT_CATEGORIES.indexOf(draft.category);
      setDraft((value) => ({ ...value, category: ACCOUNT_CATEGORIES[(index + 1) % ACCOUNT_CATEGORIES.length]! }));
    }
  }, [draft.category, formFocus, saveForm]);

  useModuleKeyboard(active, (key) => {
    if (!active || key.eventType === "release") return;
    const name = key.name.toLowerCase();
    const stop = () => key.stopPropagation();

    if (mode === "form") {
      if (name === "escape") {
        stop();
        setMode("browse");
        setEditingId(null);
        setError(null);
        return;
      }
      if ((key.ctrl || key.meta) && name === "s") {
        stop();
        saveForm();
        return;
      }
      if (name === "tab") {
        stop();
        advanceForm(key.shift ? -1 : 1);
        return;
      }
      if (formFocus === "save") {
        if (name === "space" || name === " " || name === "return" || name === "enter") {
          stop();
          saveForm();
        }
        return;
      }
      if (formFocus === "scope" || formFocus === "category" || formFocus === "favorite") {
        if (name === "space" || name === " ") {
          stop();
          activateFormField();
        } else if (name === "return" || name === "enter" || name === "down" || name === "right") {
          stop();
          advanceForm(1);
        } else if (name === "up" || name === "left") {
          stop();
          advanceForm(-1);
        }
      }
      return;
    }

    if (deleteId) {
      if (name === "escape" || name === "n") {
        stop();
        setDeleteId(null);
      } else if (name === "y" || name === "return" || name === "enter") {
        stop();
        confirmDelete();
      }
      return;
    }

    if (searchFocus) {
      if (name === "escape") {
        stop();
        setSearchFocus(false);
        setQuery("");
        searchRef.current?.blur();
      } else if (name === "tab") {
        stop();
        setSearchFocus(false);
      }
      return;
    }

    if (name === "?") {
      stop();
      onHelp();
      return;
    }
    if (name === "tab") {
      stop();
      const index = SECTIONS.findIndex((item) => item.id === section);
      chooseSection(SECTIONS[(index + 1) % SECTIONS.length]!.id);
      return;
    }
    if (/^[1-3]$/.test(name)) {
      stop();
      chooseSection(SECTIONS[Number(name) - 1]!.id);
      return;
    }

    if (section === "accounts") {
      if (name === "/") {
        stop();
        setSearchFocus(true);
        return;
      }
      if (name === "j" || name === "down") {
        stop();
        setSelected((index) => Math.min(allAccounts.ordered.length - 1, index + 1));
        return;
      }
      if (name === "k" || name === "up") {
        stop();
        setSelected((index) => Math.max(0, index - 1));
        return;
      }
      if (name === "n") {
        stop();
        openNew();
        return;
      }
      if (name === "e") {
        stop();
        openEdit();
        return;
      }
      if (name === "d") {
        stop();
        removeSelected();
        return;
      }
      if (name === "f") {
        stop();
        toggleFavorite();
        return;
      }
      if (name === "o" || name === "return" || name === "enter") {
        stop();
        openSelected();
        return;
      }
      if (name === "c") {
        stop();
        copySelected();
        return;
      }
      if (name === "r") {
        stop();
        refresh();
        return;
      }
    }

    if (section === "settings") {
      if (name === "j" || name === "down") {
        stop();
        setSettingsIndex((index) => Math.min(SETTINGS_ROWS.length - 1, index + 1));
        return;
      }
      if (name === "k" || name === "up") {
        stop();
        setSettingsIndex((index) => Math.max(0, index - 1));
        return;
      }
      if (name === "space" || name === " " || name === "return" || name === "enter") {
        stop();
        if (selectedSettings.key === "defaultScope") {
          saveSettings({ defaultScope: state.settings.defaultScope === "local" ? "remote" : "local" });
        } else {
          saveSettings({ [selectedSettings.key]: !state.settings[selectedSettings.key] });
        }
        return;
      }
      if (name === "r") {
        stop();
        refresh();
      }
    }

    if (section === "ai" && name === "r") {
      stop();
      refresh();
    }
  });

  const accountCount = manualAccounts.length + detected.length;
  const configuredProviders = ai.providers.filter((provider) => provider.configured).length;
  const localAccounts = allAccounts.local;
  const remoteAccounts = allAccounts.remote;

  return (
    <box flexGrow={1} flexDirection="column" paddingLeft={2} paddingRight={2} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0}>
        <text fg={theme.accent}>IDENTITIES</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>
          {accountCount} accounts · {ai.models.length} local models
        </text>
      </box>
      <text fg={theme.fgStrong} flexShrink={0}>Identity & AI</text>
      <text fg={theme.muted} flexShrink={0}>Local and remote accounts, models and the settings that connect them.</text>

      <box height={1} flexShrink={0} />
      <SectionTabs
        section={section}
        accountCount={accountCount}
        modelCount={ai.models.length}
        onSelect={chooseSection}
      />
      <box height={1} flexShrink={0} />

      {mode === "form" ? (
        <FormView
          draft={draft}
          focus={formFocus}
          editing={editingId !== null}
          error={error}
          width={width}
          nameRef={nameRef}
          providerRef={providerRef}
          handleRef={handleRef}
          urlRef={urlRef}
          noteRef={noteRef}
          onDraft={setDraft}
          onFocus={setFormFocus}
          onSave={saveForm}
          onNext={() => advanceForm(1)}
        />
      ) : section === "accounts" ? (
        <box flexGrow={1} minHeight={1} flexDirection={wide ? "row" : "column"}>
          <box flexDirection="column" width={wide ? undefined : "100%"} flexGrow={1} paddingRight={wide ? 2 : 0}>
            <box
              border
              borderStyle="rounded"
              borderColor={searchFocus ? theme.borderActive : theme.border}
              backgroundColor={theme.surface}
              height={3}
              paddingLeft={1}
              paddingRight={1}
              flexShrink={0}
            >
              <box flexDirection="row" height={1} alignItems="center">
                <text fg={theme.accent}>› </text>
                <input
                  ref={searchRef}
                  flexGrow={1}
                  value={query}
                  focused={searchFocus}
                  placeholder="Filter accounts by name, provider or handle"
                  onInput={setQuery}
                  backgroundColor={theme.surface}
                  focusedTextColor={theme.fgStrong}
                  cursorColor={theme.accent}
                />
                <text fg={theme.dim}> /</text>
              </box>
            </box>
            <box height={1} flexShrink={0} />
            <box flexGrow={1} minHeight={1} flexDirection="column">
              {allAccounts.ordered.length === 0 ? (
                <box flexDirection="column">
                  <text fg={theme.muted}>{query ? "No accounts match this filter." : "No accounts yet."}</text>
                  <text fg={theme.dim}>Press n to add a local or remote account.</text>
                </box>
              ) : (
                <scrollbox ref={listRef} flexGrow={1} scrollY>
                  <AccountGroup
                    label="Local"
                    accounts={localAccounts}
                    offset={0}
                    selected={selected}
                    compact={width < 100}
                    onSelect={setSelected}
                  />
                  <box height={1} />
                  <AccountGroup
                    label="Remote"
                    accounts={remoteAccounts}
                    offset={localAccounts.length}
                    selected={selected}
                    compact={width < 100}
                    onSelect={setSelected}
                  />
                </scrollbox>
              )}
            </box>
          </box>

          <AccountDetail
            account={selectedAccount}
            width={wide ? Math.max(34, Math.min(42, Math.floor(width * 0.38))) : width - 4}
            deleting={deleteId !== null}
            onCancelDelete={() => setDeleteId(null)}
            onConfirmDelete={confirmDelete}
            onEdit={openEdit}
            onFavorite={toggleFavorite}
            onOpen={openSelected}
            onCopy={copySelected}
            onNew={openNew}
          />
        </box>
      ) : section === "ai" ? (
        <AiPanel inventory={ai} settings={state.settings} width={width} />
      ) : (
        <SettingsPanel
          settings={state.settings}
          selected={settingsIndex}
          storage={storage}
          width={width}
          onSelect={setSettingsIndex}
          onToggle={(key) => {
            if (key === "defaultScope") {
              saveSettings({ defaultScope: state.settings.defaultScope === "local" ? "remote" : "local" });
            } else {
              saveSettings({ [key]: !state.settings[key] });
            }
          }}
        />
      )}

      <box height={1} flexShrink={0} />
      <text fg={theme.dim}>
        {mode === "form"
          ? "Enter next · Space change · Ctrl+S save · Esc cancel"
          : deleteId
            ? "Enter / y delete · Esc / n cancel"
            : section === "accounts"
              ? width < 90
                ? "/ filter · j k · n new · e edit · f · o · d · r"
                : "/ filter · j k select · n new · e edit · f favorite · o open · c copy · d delete · r refresh"
              : section === "settings"
                ? "j k choose · Space toggle · r refresh · 1 accounts · 2 ai · 3 settings"
                : "r refresh · Tab sections · 1 accounts · 2 ai · 3 settings · ? keys"}
      </text>
      <box height={1} />
    </box>
  );
}

function SectionTabs({
  section,
  accountCount,
  modelCount,
  onSelect,
}: {
  section: Section;
  accountCount: number;
  modelCount: number;
  onSelect: (section: Section) => void;
}) {
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      {SECTIONS.map((item) => {
        const active = item.id === section;
        const count = item.id === "accounts" ? accountCount : item.id === "ai" ? modelCount : null;
        return (
          <box key={item.id} paddingRight={3} onMouseDown={() => onSelect(item.id)}>
            <text fg={active ? theme.accent : theme.muted}>
              {active ? "▸ " : "  "}
              {item.label}
              {count === null ? "" : ` ${count}`}
            </text>
          </box>
        );
      })}
    </box>
  );
}

function AccountGroup({
  label,
  accounts,
  offset,
  selected,
  compact,
  onSelect,
}: {
  label: string;
  accounts: ProfileAccount[];
  offset: number;
  selected: number;
  compact: boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <>
      <text fg={theme.fgStrong}>
        {label.toUpperCase()} <span fg={theme.dim}>{accounts.length}</span>
      </text>
      {accounts.length === 0 ? (
        <text fg={theme.dim}>  none</text>
      ) : (
        accounts.map((account, index) => {
          const position = offset + index;
          return (
            <AccountRow
              key={account.id}
              account={account}
              selected={position === selected}
              compact={compact}
              id={`profile-account-${position}`}
              onSelect={() => onSelect(position)}
            />
          );
        })
      )}
    </>
  );
}

function AccountRow({
  account,
  selected,
  compact,
  id,
  onSelect,
}: {
  account: ProfileAccount;
  selected: boolean;
  compact: boolean;
  id: string;
  onSelect: () => void;
}) {
  return (
    <box
      id={id}
      flexDirection="row"
      height={1}
      width="100%"
      backgroundColor={selected ? theme.surface : undefined}
      onMouseDown={onSelect}
    >
      <text fg={account.favorite ? theme.accent : theme.dim}>{account.favorite ? "★ " : "  "}</text>
      <text fg={selected ? theme.fgStrong : theme.fg}>{clip(account.name, compact ? 14 : 22)}</text>
      <text fg={theme.dim}> {clip(account.provider, compact ? 9 : 14)}</text>
      <text fg={theme.muted}> {clip(account.handle, compact ? 11 : 24)}</text>
      <box flexGrow={1} />
      {compact ? null : (
        <text fg={sourceLabel(account) === "manual" ? theme.dim : theme.accent}>
          {clip(sourceLabel(account), 14)}
        </text>
      )}
    </box>
  );
}

function AccountDetail({
  account,
  width,
  deleting,
  onCancelDelete,
  onConfirmDelete,
  onEdit,
  onFavorite,
  onOpen,
  onCopy,
  onNew,
}: {
  account: ProfileAccount | null;
  width: number;
  deleting: boolean;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onEdit: () => void;
  onFavorite: () => void;
  onOpen: () => void;
  onCopy: () => void;
  onNew: () => void;
}) {
  if (!account) {
    return (
      <box flexDirection="column" width={width} flexShrink={0} paddingLeft={2}>
        <text fg={theme.fgStrong}>No selection</text>
        <text fg={theme.muted}>Add an account to keep a local inventory of your identities.</text>
        <box height={1} />
        <text fg={theme.dim}>n new account · / filter</text>
      </box>
    );
  }

  if (deleting) {
    return (
      <box flexDirection="column" width={width} flexShrink={0} paddingLeft={2}>
        <text fg={theme.danger}>Delete this account?</text>
        <text fg={theme.fgStrong}>{clip(account.name, width - 2)}</text>
        <text fg={theme.muted}>The metadata entry is removed; the account itself is untouched.</text>
        <box height={1} />
        <box flexDirection="row" gap={2}>
          <box onMouseDown={onCancelDelete}>
            <text fg={theme.dim}>cancel</text>
          </box>
          <box onMouseDown={onConfirmDelete}>
            <text fg={theme.danger}>delete</text>
          </box>
        </box>
        <text fg={theme.dim}>Enter / y delete · Esc / n cancel</text>
      </box>
    );
  }

  return (
    <box flexDirection="column" width={width} flexShrink={0} paddingLeft={2}>
      <box flexDirection="row" height={1}>
        <text fg={theme.fgStrong}>{clip(account.name, width - 8)}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>{account.favorite ? "★" : ""}</text>
      </box>
      <text fg={theme.muted}>
        {account.provider} · {account.category} ·{" "}
        <span fg={scopeColor(account.scope)}>{account.scope}</span>
      </text>
      <text fg={theme.fg}>{clip(account.handle || "no handle", width - 2)}</text>
      <box height={1} />
      <text fg={theme.dim}>{clip(sourceLabel(account), width - 2)}</text>
      {account.url ? <text fg={theme.muted}>{clip(account.url, width - 2)}</text> : null}
      {account.note ? <text fg={theme.muted}>{clip(account.note, width - 2)}</text> : null}
      <box height={1} />
      {isDetected(account) ? (
        <text fg={theme.dim}>Detected accounts are read-only. Add a manual account to edit it.</text>
      ) : (
        <box flexDirection="column">
          <text fg={theme.dim}>e edit · f favorite</text>
          <text fg={theme.dim}>d delete</text>
        </box>
      )}
      <text fg={theme.dim}>o open · c copy handle</text>
      <box flexGrow={1} />
      <text fg={theme.dim}>n new account · / filter</text>
      <text fg={theme.dim}>Esc closes the filter</text>
    </box>
  );
}

function FormView({
  draft,
  focus,
  editing,
  error,
  width,
  nameRef,
  providerRef,
  handleRef,
  urlRef,
  noteRef,
  onDraft,
  onFocus,
  onSave,
  onNext,
}: {
  draft: FormDraft;
  focus: FormFocus;
  editing: boolean;
  error: string | null;
  width: number;
  nameRef: RefObject<InputRenderable | null>;
  providerRef: RefObject<InputRenderable | null>;
  handleRef: RefObject<InputRenderable | null>;
  urlRef: RefObject<InputRenderable | null>;
  noteRef: RefObject<InputRenderable | null>;
  onDraft: (draft: FormDraft) => void;
  onFocus: (focus: FormFocus) => void;
  onSave: () => void;
  onNext: () => void;
}) {
  return (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      <text fg={theme.fgStrong}>{editing ? "Edit account" : "New account"}</text>
      <text fg={theme.muted}>
        {editing ? "Update the metadata stored locally." : `Adding to ${draft.scope} accounts.`}
      </text>
      {error ? <text fg={theme.danger}>{clip(error, width - 4)}</text> : null}
      <box height={1} />
      <FormInput
        label="Name"
        value={draft.name}
        focus={focus === "name"}
        inputRef={nameRef}
        onChange={(name) => onDraft({ ...draft, name })}
        onNext={onNext}
      />
      <FormInput
        label="Provider"
        value={draft.provider}
        focus={focus === "provider"}
        inputRef={providerRef}
        onChange={(provider) => onDraft({ ...draft, provider })}
        onNext={onNext}
        placeholder="Gmail, GitHub, Instagram…"
      />
      <FormInput
        label="Handle"
        value={draft.handle}
        focus={focus === "handle"}
        inputRef={handleRef}
        onChange={(handle) => onDraft({ ...draft, handle })}
        onNext={onNext}
        placeholder="email, @username or account id"
      />
      <FormInput
        label="URL"
        value={draft.url}
        focus={focus === "url"}
        inputRef={urlRef}
        onChange={(url) => onDraft({ ...draft, url })}
        onNext={onNext}
        placeholder="optional profile URL"
      />
      <FormInput
        label="Note"
        value={draft.note}
        focus={focus === "note"}
        inputRef={noteRef}
        onChange={(note) => onDraft({ ...draft, note })}
        onNext={onNext}
        placeholder="optional context"
      />
      <box height={1} />
      <FormChoice
        label="Scope"
        value={draft.scope}
        active={focus === "scope"}
        onClick={() => onFocus("scope")}
        options={["local", "remote"]}
        onOption={(scope) => onDraft({ ...draft, scope: scope as AccountScope })}
      />
      <FormChoice
        label="Category"
        value={draft.category}
        active={focus === "category"}
        onClick={() => onFocus("category")}
        options={[...ACCOUNT_CATEGORIES]}
        onOption={(category) => onDraft({ ...draft, category: category as AccountCategory })}
      />
      <box
        flexDirection="row"
        height={1}
        backgroundColor={focus === "favorite" ? theme.surface : undefined}
        onMouseDown={() => {
          onFocus("favorite");
          onDraft({ ...draft, favorite: !draft.favorite });
        }}
      >
        <box width={12} flexShrink={0}>
          <text fg={theme.muted}>Favorite</text>
        </box>
        <text fg={draft.favorite ? theme.accent : theme.dim}>{draft.favorite ? "★ yes" : "☆ no"}</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>Space toggle</text>
      </box>
      <box height={1} />
      <box
        flexDirection="row"
        height={1}
        backgroundColor={focus === "save" ? theme.surface : undefined}
        onMouseDown={() => {
          onFocus("save");
          onSave();
        }}
      >
        <text fg={focus === "save" ? theme.accent : theme.dim}>{focus === "save" ? "▸ " : "  "}</text>
        <text fg={theme.fgStrong}>Save account</text>
        <box flexGrow={1} />
        <text fg={theme.dim}>Enter / Ctrl+S</text>
      </box>
      <box flexGrow={1} />
      <text fg={theme.dim}>No passwords, tokens or key values are stored.</text>
      <box height={1} />
    </box>
  );
}

function FormInput({
  label,
  value,
  focus,
  inputRef,
  onChange,
  onNext,
  placeholder,
}: {
  label: string;
  value: string;
  focus: boolean;
  inputRef: RefObject<InputRenderable | null>;
  onChange: (value: string) => void;
  onNext: () => void;
  placeholder?: string;
}) {
  return (
    <box flexDirection="row" height={1} backgroundColor={focus ? theme.surface : undefined}>
      <box width={12} flexShrink={0}>
        <text fg={theme.muted}>{label}</text>
      </box>
      <input
        ref={inputRef}
        flexGrow={1}
        value={value}
        focused={focus}
        placeholder={placeholder}
        onInput={onChange}
        onSubmit={(value) => {
          onChange(value);
          onNext();
        }}
        backgroundColor={focus ? theme.surface : theme.bg}
        focusedTextColor={theme.fg}
        cursorColor={theme.accent}
      />
    </box>
  );
}

function FormChoice({
  label,
  value,
  active,
  options,
  onClick,
  onOption,
}: {
  label: string;
  value: string;
  active: boolean;
  options: readonly string[];
  onClick: () => void;
  onOption: (value: string) => void;
}) {
  return (
    <box
      flexDirection="row"
      height={1}
      backgroundColor={active ? theme.surface : undefined}
      onMouseDown={onClick}
    >
      <box width={12} flexShrink={0}>
        <text fg={theme.muted}>{label}</text>
      </box>
      {options.map((option) => (
        <box key={option} paddingRight={2} onMouseDown={() => onOption(option)}>
          <text fg={option === value ? theme.accent : theme.dim}>
            {option === value ? "● " : "○ "}
            {option}
          </text>
        </box>
      ))}
      <box flexGrow={1} />
      {active ? <text fg={theme.dim}>Space cycle</text> : null}
    </box>
  );
}

function AiPanel({
  inventory,
  settings,
  width,
}: {
  inventory: AiInventory;
  settings: ProfileSettings;
  width: number;
}) {
  const configured = inventory.providers.filter((provider) => provider.configured).length;
  const wide = width >= 80;
  return (
    <box flexGrow={1} minHeight={1} flexDirection={wide ? "row" : "column"}>
      <box flexDirection="column" flexGrow={1} paddingRight={wide ? 2 : 0}>
        <text fg={theme.fgStrong}>Local models</text>
        <text fg={theme.muted}>
          {settings.detectOllama ? `${inventory.models.length} installed through Ollama` : "Local model detection is off in Settings"}
        </text>
        <box height={1} />
        {inventory.models.length === 0 ? (
          <text fg={theme.dim}>
            {settings.detectOllama
              ? inventory.ollamaAvailable
                ? "No Ollama models found. Pull one with `ollama pull`."
                : "Ollama is not installed."
              : "Turn on Detect Ollama models in Settings."}
          </text>
        ) : (
          inventory.models.map((model) => (
            <box key={model.id} flexDirection="row" height={1}>
              <text fg={theme.accent}>●</text>
              <text fg={theme.fg}> {clip(model.name, Math.max(18, width / 2 - 10))}</text>
              <box flexGrow={1} />
              <text fg={theme.muted}>{model.provider}</text>
              <text fg={theme.dim}> {model.detail}</text>
            </box>
          ))
        )}
        <box height={1} />
        <text fg={theme.dim}>Local inventory only; no model is downloaded or run here.</text>
      </box>

      <box flexDirection="column" flexGrow={1}>
        <text fg={theme.fgStrong}>Remote providers</text>
        <text fg={theme.muted}>
          {settings.detectProviders ? `${configured} of ${inventory.providers.length} keys detected` : "Provider key scanning is off in Settings"}
        </text>
        <box height={1} />
        {inventory.providers.length === 0 ? (
          <text fg={theme.dim}>Turn on Check AI provider keys in Settings.</text>
        ) : (
          inventory.providers.map((provider) => (
            <box key={provider.id} flexDirection="row" height={1}>
              <text fg={provider.configured ? theme.accent : theme.dim}>●</text>
              <text fg={provider.configured ? theme.fg : theme.muted}> {provider.name}</text>
              <box flexGrow={1} />
              <text fg={theme.dim}>
                {provider.configured ? "configured" : clip(provider.envVars.join(" / "), 28)}
              </text>
            </box>
          ))
        )}
        <box height={1} />
        <text fg={theme.dim}>Environment variable names are checked; values are never read.</text>
        <text fg={theme.dim}>Use Settings to refresh detection.</text>
      </box>
    </box>
  );
}

function SettingsPanel({
  settings,
  selected,
  storage,
  width,
  onSelect,
  onToggle,
}: {
  settings: ProfileSettings;
  selected: number;
  storage: string;
  width: number;
  onSelect: (index: number) => void;
  onToggle: (key: SettingKey) => void;
}) {
  return (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      {SETTINGS_ROWS.map((row, index) => {
        const active = index === selected;
        const value =
          row.key === "defaultScope"
            ? settings.defaultScope
            : settings[row.key]
              ? "on"
              : "off";
        return (
          <box
            key={row.key}
            flexDirection="row"
            height={1}
            backgroundColor={active ? theme.surface : undefined}
            onMouseDown={() => {
              onSelect(index);
              onToggle(row.key);
            }}
          >
            <text fg={active ? theme.accent : theme.dim}>{active ? "▸ " : "  "}</text>
            <text fg={active ? theme.fgStrong : theme.fg}>
              {row.label}
              {row.key === "defaultScope" ? `: ${value}` : ""}
            </text>
            <box flexGrow={1} />
            <text fg={row.key !== "defaultScope" && settings[row.key] ? theme.accent : theme.dim}>
              {row.key === "defaultScope" ? "Space switch" : value}
            </text>
          </box>
        );
      })}
      <box height={1} />
      <text fg={theme.dim}>Identities store: {clip(storage, Math.max(36, width - 16))}</text>
      <text fg={theme.dim}>Metadata only. Mimir never stores passwords, OAuth tokens or API key values.</text>
      <box height={1} />
      <text fg={theme.dim}>Changing a detection setting refreshes the inventory immediately.</text>
      <box flexGrow={1} />
      <text fg={theme.dim}>j k choose · Space toggle · r refresh · Tab sections</text>
      <box height={1} />
    </box>
  );
}
