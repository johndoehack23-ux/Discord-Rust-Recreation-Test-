(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByStoreName } = vendetta.metro;
  const { before, after, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React, ReactNative, clipboard } = vendetta.metro.common;
  const { ScrollView, View, Text, TouchableOpacity } = ReactNative;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormInput, FormRow } = Forms;

  const DEFAULTS = {
    azureMode: true,
    antiLogout: true,
    autoLogin: true,
    savedToken: "",
    onlineStatus: "dnd",
    autoOnline: false,
    customStatus: "",
    readAllMessages: true,
    autoRestartOnError: true,
    lastAutoRestart: 0,
    windMessage: true,
    tapToCopy: true,
    fastActions: true,
    blockTelemetry: true,
    hideGiftButton: true,
    hideActiveNow: false,
    noBurstAnimations: true,
    cleanCodeBlocks: false
  };

  for (const [k, v] of Object.entries(DEFAULTS)) {
    storage[k] ??= v;
  }

  if (storage.onlineStatus !== "idle" && storage.onlineStatus !== "dnd") {
    storage.onlineStatus = "dnd";
  }

  const STATUS_OPTIONS = [
    { label: "Idle", value: "idle" },
    { label: "DND", value: "dnd" }
  ];

  const patches = [];
  let loginInterval = null;
  let readInterval = null;
  let onlineInterval = null;
  let syncPresenceFn = null;
  let forceLoginFn = null;
  let restartScheduled = false;
  let manualLogoutAllowed = false;
  let lastLoginAttempt = 0;
  let lastTapId = null;
  let lastTapTime = 0;

  function cleanToken(raw) {
    return (raw || "").replace(/^"|"$/g, "").replace(/^Bot\s+/i, "").trim();
  }

  function triggerSafeRestart(reason) {
    if (!storage.azureMode || !storage.autoRestartOnError || restartScheduled) return;
    const now = Date.now();
    if (now - (storage.lastAutoRestart || 0) < 45000) return;

    restartScheduled = true;
    storage.lastAutoRestart = now;
    showToast(`Azure [BETA V0.5]: ${reason} — Restarting...`);

    setTimeout(() => {
      try {
        const Updater =
          ReactNative?.NativeModules?.BundleUpdaterManager ||
          findByProps("reload");
        if (Updater?.reload) {
          Updater.reload();
        }
      } catch (e) {
        console.error("[Azure BETA V0.5] Reload failed:", e);
        restartScheduled = false;
      }
    }, 1200);
  }

  function parseCustomStatus(raw) {
    const trimmed = (raw || "").trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s+(.*)$/u);
    if (match) {
      return {
        text: match[2].trim(),
        emoji_name: match[1]
      };
    }
    return {
      text: trimmed,
      emoji_name: null
    };
  }
    function AzureSettingsPage() {
    const [, forceUpdate] = React.useReducer((x) => x + 1, 0);
    const [dropdownOpen, setDropdownOpen] = React.useState(false);

    const toggle = (key, label, subLabel, onToggle) =>
      React.createElement(FormSwitchRow, {
        label,
        subLabel,
        value: storage[key],
        onValueChange: (v) => {
          storage[key] = v;
          forceUpdate();
          if (onToggle) onToggle(v);
        }
      });

    const currentStatusLabel =
      STATUS_OPTIONS.find((opt) => opt.value === storage.onlineStatus)?.label || "DND";

    return React.createElement(
      ScrollView,
      { style: { flex: 1 }, contentContainerStyle: { paddingBottom: 40 } },
      React.createElement(
        FormSection,
        { title: "Session Bypass & Auto-Login" },
        toggle("antiLogout", "Anti-Logout Guard (Session Bypass)", "Blocks client logouts, token removal & restores token on 4004 drops"),
        React.createElement(FormDivider, null),
        toggle("autoLogin", "Enable Auto-Login", "Automatically logs back into your saved token whenever logged out", (enabled) => {
          if (enabled && forceLoginFn) forceLoginFn(true);
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormInput, {
          title: "Account Token",
          placeholder: "Paste Discord token here",
          value: storage.savedToken,
          secureTextEntry: true,
          onChange: (v) => {
            storage.savedToken = cleanToken(v);
            forceUpdate();
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormRow, {
          label: "Force Auto-Login Now",
          subLabel: storage.savedToken ? "Tap to inject saved token & re-authenticate immediately" : "Paste your token above first",
          onPress: () => {
            if (forceLoginFn) forceLoginFn(true);
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormRow, {
          label: "Change Online Status",
          subLabel: `Selected: ${currentStatusLabel} (Tap to ${dropdownOpen ? "close" : "select"})`,
          onPress: () => setDropdownOpen((prev) => !prev)
        }),
        dropdownOpen &&
          React.createElement(
            View,
            { style: { paddingHorizontal: 16, paddingBottom: 8 } },
            ...STATUS_OPTIONS.map((opt) => {
              const isSelected = storage.onlineStatus === opt.value;
              return React.createElement(
                TouchableOpacity,
                {
                  key: opt.value,
                  onPress: () => {
                    storage.onlineStatus = opt.value;
                    setDropdownOpen(false);
                    forceUpdate();
                    if (storage.autoOnline && syncPresenceFn) syncPresenceFn(true);
                  },
                  style: {
                    paddingVertical: 10,
                    paddingHorizontal: 14,
                    marginVertical: 2,
                    borderRadius: 8,
                    backgroundColor: isSelected ? "rgba(88, 101, 242, 0.25)" : "rgba(255, 255, 255, 0.05)"
                  }
                },
                React.createElement(
                  Text,
                  {
                    style: {
                      color: isSelected ? "#5865F2" : "#FFFFFF",
                      fontWeight: isSelected ? "700" : "400",
                      fontSize: 15
                    }
                  },
                  `${isSelected ? "● " : "○ "}${opt.label}`
                )
              );
            })
          ),
        React.createElement(FormDivider, null),
        toggle("autoOnline", "Auto-Online", "Locks your account to Idle or DND 24/7 with your custom status", (enabled) => {
          if (enabled && syncPresenceFn) syncPresenceFn(true);
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormInput, {
          title: "Status",
          placeholder: "e.g. Hi or 🥷 ninja",
          value: storage.customStatus,
          onChange: (v) => {
            storage.customStatus = v;
            forceUpdate();
            if (storage.autoOnline && syncPresenceFn) syncPresenceFn(false);
          }
        })
      ),
      React.createElement(
        FormSection,
        { title: "Azure Core & Gestures" },
        toggle("azureMode", "Azure Core Mode", "Master toggle for all Azure features"),
        React.createElement(FormDivider, null),
        toggle("readAllMessages", "Read All Messages", "Marks all DM and server messages as read every 10 seconds"),
        React.createElement(FormDivider, null),
        toggle("autoRestartOnError", "Auto-Restart on Error", "Reloads app if message sending fails or 'Something went wrong' appears"),
        React.createElement(FormDivider, null),
        toggle("windMessage", "Wind Message (Instant Double-Tap Delete)", "Zero-delay double-tap on your own messages to delete instantly"),
        React.createElement(FormDivider, null),
        toggle("tapToCopy", "Quick-Copy Message Content (1-Tap)", "Tap once on other users' messages to copy text to clipboard"),
        React.createElement(FormDivider, null),
        toggle("fastActions", "Fast Send, Edit & Reactions", "Skips extra send overhead and reaction delays"),
        React.createElement(FormDivider, null),
        toggle("blockTelemetry", "Silent Typing & No Analytics", "Blocks background telemetry and typing packets")
      ),
      React.createElement(
        FormSection,
        { title: "Visual & UI Declutter" },
        toggle("hideGiftButton", "Hide Nitro Gift & Boost Buttons", "Removes the Gift box icon next to the chat bar"),
        React.createElement(FormDivider, null),
        toggle("hideActiveNow", "Hide Active Now / Friend Activity", "Removes top activity cards in your DMs list"),
        React.createElement(FormDivider, null),
        toggle("noBurstAnimations", "No Super-Reaction / Burst Effects", "Disables laggy screen-shake and burst emoji animations"),
        React.createElement(FormDivider, null),
        toggle("cleanCodeBlocks", "Clean OLED Code Blocks", "Strips heavy syntax-highlighting overhead on large code blocks")
      )
    );
  }
      return {
    settings: AzureSettingsPage,

    onLoad() {
      setTimeout(() => {
        try {
          const MessageStore = findByStoreName("MessageStore");
          const UserStore = findByStoreName("UserStore");
          const AuthStore = findByStoreName("AuthenticationStore");
          const ReadStateStore = findByStoreName("ReadStateStore");
          const ChannelStore = findByStoreName("ChannelStore");
          const FluxDispatcher = findByProps("dispatch", "subscribe");
          const LoginActions =
            findByProps("loginToken") ||
            findByProps("loginWithToken") ||
            findByProps("switchAccountToken");
          const LogoutActions = findByProps("logout");
          const TokenManager = findByProps("removeToken", "getToken", "setToken");
          const MessageActions = findByProps("sendMessage", "deleteMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");
          const AckModule = findByProps("ack", "bulkAck");
          const ProtoSettings = findByProps("PreloadedUserSettingsActionCreators")?.PreloadedUserSettingsActionCreators;
          const LegacySettings =
            findByProps("updateRemoteSettings") ||
            findByProps("setStatus", "setCustomStatus");

          if (LogoutActions?.logout) {
            patches.push(
              instead("logout", LogoutActions, (args, orig) => {
                if (storage.azureMode && storage.antiLogout && !manualLogoutAllowed) {
                  showToast("Azure [BETA V0.5]: Blocked forced logout");
                  return Promise.resolve();
                }
                return orig(...args);
              })
            );
          }

          if (TokenManager?.removeToken) {
            patches.push(
              instead("removeToken", TokenManager, (args, orig) => {
                if (storage.azureMode && storage.antiLogout && !manualLogoutAllowed) {
                  const token = cleanToken(storage.savedToken);
                  if (token && TokenManager?.setToken) {
                    TokenManager.setToken(token);
                  }
                  return;
                }
                return orig(...args);
              })
            );
          }

          if (TokenManager?.setToken) {
            patches.push(
              before("setToken", TokenManager, (args) => {
                if (!storage.azureMode || !storage.antiLogout || manualLogoutAllowed) return;
                const token = cleanToken(storage.savedToken);
                if (!args[0] && token) {
                  args[0] = token;
                }
              })
            );
          }

          const performAutoLogin = (force = false) => {
            if (!storage.azureMode) return;
            if (!force && !storage.autoLogin) return;

            const token = cleanToken(storage.savedToken);
            if (!token) {
              if (force) showToast("Azure [BETA V0.5]: No token saved");
              return;
            }

            const currentUser = UserStore?.getCurrentUser?.();
            const activeToken = AuthStore?.getToken?.() || TokenManager?.getToken?.();

            if (!force && currentUser && activeToken === token) return;

            const now = Date.now();
            if (!force && now - lastLoginAttempt < 5000) return;
            lastLoginAttempt = now;

            try {
              if (TokenManager?.setToken) {
                TokenManager.setToken(token);
              }
              if (LoginActions?.loginToken) {
                LoginActions.loginToken(token);
              } else if (LoginActions?.loginWithToken) {
                LoginActions.loginWithToken(token);
              } else if (LoginActions?.switchAccountToken) {
                LoginActions.switchAccountToken(token);
              } else if (FluxDispatcher?.dispatch) {
                FluxDispatcher.dispatch({ type: "LOGIN_SUCCESS", token });
              }
              showToast("Azure [BETA V0.5]: Logging in with saved token...");
            } catch (err) {
              console.error("[Azure BETA V0.5] Auto-login error:", err);
            }
          };

          forceLoginFn = performAutoLogin;
          performAutoLogin(false);
          loginInterval = setInterval(() => performAutoLogin(false), 3000);

          const markAllAsRead = () => {
            if (!storage.azureMode || !storage.readAllMessages) return;
            if (!UserStore?.getCurrentUser?.()) return;

            const unreadStates = ReadStateStore?.getAllReadStates?.() || [];
            const toAck = [];

            for (const state of unreadStates) {
              if (!state?.channelId) continue;
              const hasUnread =
                ReadStateStore?.hasUnread?.(state.channelId) ||
                (state.mentionCount && state.mentionCount > 0);
              if (hasUnread) {
                const lastMsgId =
                  state.lastMessageId ||
                  MessageStore?.getLastMessageId?.(state.channelId) ||
                  ChannelStore?.getChannel?.(state.channelId)?.lastMessageId;
                if (lastMsgId) {
                  toAck.push({ channelId: state.channelId, messageId: lastMsgId });
                }
              }
            }

            if (toAck.length > 0) {
              if (AckModule?.bulkAck) {
                AckModule.bulkAck(toAck);
              } else if (AckModule?.ack) {
                for (const item of toAck) {
                  AckModule.ack(item.channelId);
                }
              }
            }
          };

          markAllAsRead();
          readInterval = setInterval(markAllAsRead, 10000);

          const applyAutoOnline = (notify = false) => {
            if (!storage.azureMode || !storage.autoOnline) return;
            if (!UserStore?.getCurrentUser?.()) return;

            const targetStatus = storage.onlineStatus === "idle" ? "idle" : "dnd";
            const parsed = parseCustomStatus(storage.customStatus);

            try {
              if (ProtoSettings?.updateAsync) {
                ProtoSettings.updateAsync(
                  "status",
                  (statusProto) => {
                    if (statusProto.status) statusProto.status.value = targetStatus;
                    if (parsed) {
                      statusProto.customStatus = {
                        text: parsed.text || "",
                        emojiName: parsed.emoji_name || "",
                        emojiId: "0",
                        expiresAtMs: "0"
                      };
                    } else {
                      statusProto.customStatus = undefined;
                    }
                  },
                  1
                );
              } else if (LegacySettings?.updateRemoteSettings) {
                LegacySettings.updateRemoteSettings({
                  status: targetStatus,
                  customStatus: parsed
                });
              } else {
                LegacySettings?.setStatus?.(targetStatus);
                LegacySettings?.setCustomStatus?.(parsed);
              }
              if (notify) {
                showToast(`Azure [BETA V0.5]: Status set to ${targetStatus.toUpperCase()}`);
              }
            } catch (_) {}
          };

          syncPresenceFn = applyAutoOnline;
          applyAutoOnline(false);
          onlineInterval = setInterval(() => applyAutoOnline(false), 30000);
                          if (FluxDispatcher?.dispatch) {
            patches.push(
              instead("dispatch", FluxDispatcher, (args, orig) => {
                const action = args[0];
                if (storage.azureMode && action && typeof action === "object") {
                  if (
                    storage.antiLogout &&
                    !manualLogoutAllowed &&
                    (action.type === "LOGOUT" ||
                      action.type === "AUTH_SESSION_INVALIDATED" ||
                      (action.type === "CONNECTION_CLOSED" && action.code === 4004))
                  ) {
                    const token = cleanToken(storage.savedToken);
                    if (token) {
                      setTimeout(() => performAutoLogin(true), 400);
                    }
                    if (action.type === "LOGOUT" || action.type === "AUTH_SESSION_INVALIDATED") {
                      return;
                    }
                  }

                  if (storage.autoRestartOnError) {
                    if (action.type === "MESSAGE_SEND_FAILED") {
                      const errCode = action.errorCode || action.code || action.status;
                      if (errCode !== 403 && errCode !== 50007 && errCode !== 50013) {
                        triggerSafeRestart("Message send failed");
                      }
                    }

                    const serialized = JSON.stringify(action);
                    if (
                      serialized &&
                      serialized.includes("Something went wrong") &&
                      (action.type?.includes("SAFETY") ||
                        action.type?.includes("STANDING") ||
                        action.type?.includes("ERROR") ||
                        action.type?.includes("FAIL"))
                    ) {
                      triggerSafeRestart("Account Standing error detected");
                    }
                  }
                }
                return orig(...args);
              })
            );
          }

          if (React?.createElement) {
            patches.push(
              after("createElement", React, (args, res) => {
                if (!storage.azureMode || !storage.autoRestartOnError) return res;
                const children = args[2];
                if (
                  typeof children === "string" &&
                  children.includes("Something went wrong")
                ) {
                  triggerSafeRestart("Screen error detected");
                }
                return res;
              })
            );
          }

          const handleMessageTap = (channelId, messageId) => {
            if (!storage.azureMode || !channelId || !messageId) return false;
            const msg = MessageStore?.getMessage?.(channelId, messageId);
            const me = UserStore?.getCurrentUser?.();
            if (!msg || !me) return false;

            const isOwnMessage = msg.author?.id === me.id;
            const now = Date.now();

            if (isOwnMessage && storage.windMessage) {
              if (lastTapId === messageId && now - lastTapTime <= 450) {
                lastTapId = null;
                lastTapTime = 0;
                MessageActions?.deleteMessage?.(channelId, messageId);
                return true;
              }
              lastTapId = messageId;
              lastTapTime = now;
              return false;
            }

            if (!isOwnMessage && storage.tapToCopy && msg.content) {
              clipboard?.setString?.(msg.content);
              showToast("Copied message");
              return true;
            }

            return false;
          };

          const NativeChat =
            ReactNative?.NativeModules?.DCDChatManager ||
            findByProps("onTapMessage") ||
            findByProps("handleTapMessage");

          const tapFn = NativeChat?.onTapMessage
            ? "onTapMessage"
            : NativeChat?.handleTapMessage
            ? "handleTapMessage"
            : null;

          if (NativeChat && tapFn) {
            patches.push(
              before(tapFn, NativeChat, (args) => {
                const ev = args[0]?.nativeEvent || args[0];
                const chId = ev?.channelId || ev?.message?.channel_id;
                const msgId = ev?.messageId || ev?.message?.id;
                handleMessageTap(chId, msgId);
              })
            );
          }

          const DoubleTapModule =
            findByProps("onDoubleTapMessage") ||
            findByProps("handleDoubleTapMessage");

          const dtMethod = DoubleTapModule?.onDoubleTapMessage
            ? "onDoubleTapMessage"
            : DoubleTapModule?.handleDoubleTapMessage
            ? "handleDoubleTapMessage"
            : null;

          if (DoubleTapModule && dtMethod) {
            patches.push(
              instead(dtMethod, DoubleTapModule, (args, orig) => {
                if (storage.azureMode && storage.windMessage) {
                  const ev = args[0]?.nativeEvent || args[0];
                  const chId = ev?.channelId || ev?.message?.channel_id;
                  const msgId = ev?.messageId || ev?.message?.id;
                  const msg = MessageStore?.getMessage?.(chId, msgId);
                  const me = UserStore?.getCurrentUser?.();
                  if (msg && me && msg.author?.id === me.id) {
                    MessageActions?.deleteMessage?.(chId, msgId);
                    return;
                  }
                }
                return orig(...args);
              })
            );
          }

          if (ReactionActions?.addReaction) {
            patches.push(
              instead("addReaction", ReactionActions, (args, orig) => {
                const channelId = args[0];
                const messageId = args[1];
                const extra = args[4] || args[3];
                const isDoubleTap =
                  extra === "Message Double Tap" ||
                  extra?.location === "Message Double Tap" ||
                  (typeof extra === "string" && extra.toLowerCase().includes("double"));

                if (storage.azureMode && storage.windMessage && isDoubleTap) {
                  const msg = MessageStore?.getMessage?.(channelId, messageId);
                  const me = UserStore?.getCurrentUser?.();
                  if (msg && me && msg.author?.id === me.id) {
                    MessageActions?.deleteMessage?.(channelId, messageId);
                    return;
                  }
                }

                if (storage.azureMode && (storage.fastActions || storage.noBurstAnimations) && typeof args[3] === "boolean") {
                  args[3] = false;
                }
                return orig(...args);
              })
            );
                  }
                          const ChatInputProps = findByProps("canShowGiftButton") || findByProps("shouldShowGiftButton");
          if (ChatInputProps) {
            const giftFn = ChatInputProps.canShowGiftButton ? "canShowGiftButton" : "shouldShowGiftButton";
            patches.push(
              instead(giftFn, ChatInputProps, (args, orig) => {
                if (storage.azureMode && storage.hideGiftButton) return false;
                return orig(...args);
              })
            );
          }

          const NowPlayingStore = findByStoreName("NowPlayingStore") || findByProps("getNowPlayingCards");
          if (NowPlayingStore?.getNowPlayingCards) {
            patches.push(
              instead("getNowPlayingCards", NowPlayingStore, (args, orig) => {
                if (storage.azureMode && storage.hideActiveNow) return [];
                return orig(...args);
              })
            );
          }

          const SyntaxHighlighter = findByProps("highlight", "getLanguage");
          if (SyntaxHighlighter?.highlight) {
            patches.push(
              instead("highlight", SyntaxHighlighter, (args, orig) => {
                if (storage.azureMode && storage.cleanCodeBlocks) return null;
                return orig(...args);
              })
            );
          }

          if (MessageActions?.sendMessage) {
            patches.push(
              instead("sendMessage", MessageActions, (args, orig) => {
                if (storage.azureMode && storage.fastActions && args[3]) {
                  args[3].tts = false;
                }
                const res = orig(...args);
                if (res && typeof res.catch === "function") {
                  res.catch((err) => {
                    const code = err?.body?.code || err?.status;
                    if (code !== 403 && code !== 50007 && code !== 50013) {
                      triggerSafeRestart("Message send error");
                    }
                  });
                }
                return res;
              })
            );
          }

          if (TypingActions?.startTyping) {
            patches.push(
              instead("startTyping", TypingActions, (args, orig) => {
                if (storage.azureMode && storage.blockTelemetry) return;
                return orig(...args);
              })
            );
          }

          if (Analytics?.track) {
            patches.push(
              instead("track", Analytics, (args, orig) => {
                if (storage.azureMode && storage.blockTelemetry) return;
                return orig(...args);
              })
            );
          }

          showToast("Azure [BETA V0.5]");
        } catch (e) {
          console.error("[Azure BETA V0.5]", e);
        }
      }, 800);
    },

    onUnload() {
      syncPresenceFn = null;
      forceLoginFn = null;
      if (loginInterval) {
        clearInterval(loginInterval);
        loginInterval = null;
      }
      if (readInterval) {
        clearInterval(readInterval);
        readInterval = null;
      }
      if (onlineInterval) {
        clearInterval(onlineInterval);
        onlineInterval = null;
      }
      for (const unpatch of patches) {
        if (typeof unpatch === "function") unpatch();
      }
      patches.length = 0;
    }
  };
})();
          
