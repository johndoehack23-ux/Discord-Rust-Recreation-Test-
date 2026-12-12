(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByStoreName } = vendetta.metro;
  const { before, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React, ReactNative, clipboard } = vendetta.metro.common;
  const { ScrollView, View, Text, TouchableOpacity } = ReactNative;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormInput, FormRow } = Forms;

  const DEFAULTS = {
    azureMode: true,
    autoLogin: false,
    savedToken: "",
    onlineStatus: "online",
    autoOnline: false,
    customStatus: "",
    readAllMessages: true,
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

  const STATUS_OPTIONS = [
    { label: "Online", value: "online" },
    { label: "Idle", value: "idle" },
    { label: "DND", value: "dnd" }
  ];

  const patches = [];
  let loginInterval = null;
  let readInterval = null;
  let onlineInterval = null;
  let syncPresenceFn = null;
  let lastTapId = null;
  let lastTapTime = 0;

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
      STATUS_OPTIONS.find((opt) => opt.value === storage.onlineStatus)?.label || "Online";

    return React.createElement(
      ScrollView,
      { style: { flex: 1 }, contentContainerStyle: { paddingBottom: 40 } },
      React.createElement(
        FormSection,
        { title: "Auto-Login & Presence" },
        toggle("autoLogin", "Enable Auto-Login", "Automatically logs into your saved token if logged out"),
        React.createElement(FormDivider, null),
        React.createElement(FormInput, {
          title: "Account Token",
          placeholder: "Paste Discord token here",
          value: storage.savedToken,
          secureTextEntry: true,
          onChange: (v) => {
            storage.savedToken = v.trim();
            forceUpdate();
            if (storage.autoOnline && syncPresenceFn) syncPresenceFn(true);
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
        toggle("autoOnline", "Auto-Online", "Keeps your account online 24/7 with your selected status", (enabled) => {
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
          const LoginActions = findByProps("loginToken");
          const MessageActions = findByProps("sendMessage", "deleteMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");
          const AckModule = findByProps("ack", "bulkAck");
          const ProtoSettings = findByProps("PreloadedUserSettingsActionCreators")?.PreloadedUserSettingsActionCreators;
          const LegacySettings =
            findByProps("updateRemoteSettings") ||
            findByProps("setStatus", "setCustomStatus");

          const attemptAutoLogin = () => {
            if (!storage.azureMode || !storage.autoLogin || !storage.savedToken) return;
            const currentUser = UserStore?.getCurrentUser?.();
            const isAuthenticated = AuthStore?.isAuthenticated?.();

            if (!currentUser && !isAuthenticated && LoginActions?.loginToken) {
              LoginActions.loginToken(storage.savedToken);
              showToast("Azure: Auto-logging in...");
              clearInterval(loginInterval);
              loginInterval = null;
            }
          };

          attemptAutoLogin();
          loginInterval = setInterval(attemptAutoLogin, 2500);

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
            const targetStatus = storage.onlineStatus || "online";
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
            } catch (_) {}

            const token = storage.savedToken || AuthStore?.getToken?.();
            if (token) {
              fetch("https://discord.com", {
                method: "PATCH",
                headers: {
                  "Authorization": token,
                  "Content-Type": "application/json"
                },
                body: JSON.stringify({
                  status: targetStatus,
                  custom_status: parsed
                })
              })
                .then((res) => {
                  if (notify && res.ok) {
                    showToast(`Azure: Status set to ${targetStatus.toUpperCase()}`);
                  }
                })
                .catch(() => {});
            } else if (notify) {
              showToast(`Azure: Applied ${targetStatus.toUpperCase()}`);
            }
          };

          syncPresenceFn = applyAutoOnline;
          applyAutoOnline(false);
          onlineInterval = setInterval(() => applyAutoOnline(false), 20000);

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

          if (MessageActions) {
            patches.push(
              before("sendMessage", MessageActions, (args) => {
                if (!storage.azureMode || !storage.fastActions) return;
                if (args[3]) args[3].tts = false;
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

          showToast("Azure Rust [Recreation TEST]");
        } catch (e) {
          console.error("[Azure Recreation]", e);
        }
      }, 800);
    },

    onUnload() {
      syncPresenceFn = null;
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

