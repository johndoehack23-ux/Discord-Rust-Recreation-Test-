(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByStoreName } = vendetta.metro;
  const { before, after, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React, ReactNative } = vendetta.metro.common;
  const { ScrollView, View, Text, Animated, LayoutAnimation, UIManager, Image } = ReactNative;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormInput, FormRow } = Forms;

  const DEFAULTS = {
    azureMode: true,
    autoLogin: true,
    savedToken: "",
    readAllMessages: true,
    autoRestartOnError: true,
    lastAutoRestart: 0,
    smoothFaster: true,
    hideVoiceNote: true,
    hideBlockedMessages: true,
    windMessage: true,
    hideActiveNow: false
  };

  for (const [k, v] of Object.entries(DEFAULTS)) {
    storage[k] ??= v;
  }

  const patches = [];
  let loginInterval = null;
  let readInterval = null;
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
  function AzureSettingsPage() {
    const [, forceUpdate] = React.useReducer((x) => x + 1, 0);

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

    return React.createElement(
      ScrollView,
      { style: { flex: 1 }, contentContainerStyle: { paddingBottom: 48 } },
      React.createElement(
        FormSection,
        { title: "Auto-Login & Session Bypass" },
        toggle("autoLogin", "Enable Auto-Login", "Blocks forced logouts and automatically logs back in with your saved token", (enabled) => {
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
        })
      ),
      React.createElement(
        FormSection,
        { title: "Performance & Core" },
        toggle("azureMode", "Azure Core Mode", "Master toggle for all Azure features"),
        React.createElement(FormDivider, null),
        toggle("smoothFaster", "Smooth Faster", "Makes it more Optimized + Faster"),
        React.createElement(FormDivider, null),
        toggle("hideVoiceNote", "Hide Voice Note Button", "Removes the microphone voice message button from the chat bar"),
        React.createElement(FormDivider, null),
        toggle("hideBlockedMessages", "Hide Blocked & Ignored Messages", "Completely hides blocked and ignored message bars in chat"),
        React.createElement(FormDivider, null),
        toggle("readAllMessages", "Read All Messages", "Marks all DM and server messages as read every 10 seconds"),
        React.createElement(FormDivider, null),
        toggle("autoRestartOnError", "Auto-Restart on Error", "Reloads app if message sending fails or 'Something went wrong' appears"),
        React.createElement(FormDivider, null),
        toggle("windMessage", "Wind Message (Instant Double-Tap Delete)", "Zero-delay double-tap on your own messages to delete instantly")
      ),
      React.createElement(
        FormSection,
        { title: "Visual & UI Declutter" },
        toggle("hideActiveNow", "Hide Active Now / Friend Activity", "Removes top activity cards in your DMs list")
      ),
      React.createElement(
        View,
        { style: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16, alignItems: "center" } },
        React.createElement(
          Text,
          {
            style: {
              color: "#FFFFFF",
              fontWeight: "700",
              fontSize: 14,
              letterSpacing: 0.8,
              marginBottom: 6,
              textAlign: "center"
            }
          },
          "ALL BY figure1"
        ),
        React.createElement(
          Text,
          {
            style: {
              color: "#B5BAC1",
              fontSize: 12,
              lineHeight: 18,
              textAlign: "center"
            }
          },
          "Azure is a plugin which is a way to optimize your Discord app! It removes laggy animations, cleans up clutter, keeps your session logged in, and adds fast chat shortcuts."
        )
      )
    );
  }
    return {
    settings: AzureSettingsPage,

    onLoad() {
      try {
        const ThemeManager = window?.bunny?.themes || vendetta?.themes;
        if (ThemeManager?.themes?.["azure-galaxy-main-theme"]) {
          delete ThemeManager.themes["azure-galaxy-main-theme"];
        }
        if (typeof ThemeManager?.removeTheme === "function") {
          ThemeManager.removeTheme("azure-galaxy-main-theme");
        }
      } catch (_) {}

      setTimeout(() => {
        try {
          const MessageStore = findByStoreName("MessageStore");
          const UserStore = findByStoreName("UserStore");
          const AuthStore = findByStoreName("AuthenticationStore");
          const RelationshipStore = findByStoreName("RelationshipStore");
          const ReadStateStore = findByStoreName("ReadStateStore");
          const ChannelStore = findByStoreName("ChannelStore");
          const GuildStore = findByStoreName("GuildStore");
          const GuildChannelStore = findByStoreName("GuildChannelStore");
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

          if (LogoutActions?.logout) {
            patches.push(
              instead("logout", LogoutActions, (args, orig) => {
                if (storage.azureMode && storage.autoLogin && !manualLogoutAllowed) {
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
                if (storage.azureMode && storage.autoLogin && !manualLogoutAllowed) {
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
                if (!storage.azureMode || !storage.autoLogin || manualLogoutAllowed) return;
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

            const candidateIds = new Set();

            const unreadStates = ReadStateStore?.getAllReadStates?.() || [];
            for (const st of unreadStates) {
              if (st?.channelId) candidateIds.add(st.channelId);
            }

            const dmChannels = ChannelStore?.getMutablePrivateChannels?.() || {};
            for (const id of Object.keys(dmChannels)) {
              candidateIds.add(id);
            }

            const guilds = GuildStore?.getGuilds?.() || {};
            for (const guildId of Object.keys(guilds)) {
              const chGroups = GuildChannelStore?.getChannels?.(guildId);
              const lists = [chGroups?.SELECTABLE, chGroups?.VOCAL, chGroups?.THREAD];
              for (const list of lists) {
                if (!Array.isArray(list)) continue;
                for (const entry of list) {
                  const chId = entry?.channel?.id || entry?.id;
                  if (chId) candidateIds.add(chId);
                }
              }
            }

            const toAck = [];
            for (const channelId of candidateIds) {
              const hasUnread =
                ReadStateStore?.hasUnread?.(channelId) ||
                (ReadStateStore?.getMentionCount?.(channelId) || 0) > 0;
              if (!hasUnread) continue;

              const ch = ChannelStore?.getChannel?.(channelId);
              const lastMsgId =
                ReadStateStore?.lastMessageId?.(channelId) ||
                MessageStore?.getLastMessageId?.(channelId) ||
                ch?.lastMessageId;

              if (lastMsgId) {
                toAck.push({ channelId, messageId: lastMsgId });
              }
            }

            if (toAck.length > 0) {
              if (AckModule?.bulkAck) {
                for (let i = 0; i < toAck.length; i += 50) {
                  AckModule.bulkAck(toAck.slice(i, i + 50));
                }
              } else if (AckModule?.ack) {
                for (const item of toAck) {
                  AckModule.ack(item.channelId);
                }
              }
            }
          };

          markAllAsRead();
          readInterval = setInterval(markAllAsRead, 10000);

          const isBlockedOrIgnoredUser = (userId) => {
            if (!userId || !RelationshipStore) return false;
            return Boolean(
              RelationshipStore.isBlocked?.(userId) ||
              RelationshipStore.isIgnored?.(userId)
            );
          };

          if (MessageStore?.getMessages) {
            patches.push(
              after("getMessages", MessageStore, (args, res) => {
                if (!storage.azureMode || !storage.hideBlockedMessages || !res) return res;
                if (Array.isArray(res._array)) {
                  res._array = res._array.filter((m) => !isBlockedOrIgnoredUser(m?.author?.id));
                }
                if (typeof res.forEach === "function" && res._map) {
                  for (const [id, msg] of Object.entries(res._map)) {
                    if (isBlockedOrIgnoredUser(msg?.author?.id)) {
                      delete res._map[id];
                    }
                  }
                }
                return res;
              })
            );
          }

          const ChatRowsModule =
            findByProps("createMessageRecord") ||
            findByProps("generateMessageRows") ||
            findByProps("buildMessageRows");

          if (ChatRowsModule) {
            for (const rowFn of ["generateMessageRows", "buildMessageRows"]) {
              if (typeof ChatRowsModule[rowFn] === "function") {
                patches.push(
                  after(rowFn, ChatRowsModule, (args, rows) => {
                    if (!storage.azureMode || !storage.hideBlockedMessages || !Array.isArray(rows)) return rows;
                    return rows.filter((row) => {
                      const typeStr = String(row?.type || "").toUpperCase();
                      if (typeStr.includes("BLOCKED") || typeStr.includes("IGNORED")) return false;
                      const authorId = row?.message?.author?.id || row?.author?.id;
                      return !isBlockedOrIgnoredUser(authorId);
                    });
                  })
                );
              }
            }
          }
                    if (Animated?.timing) {
            patches.push(
              before("timing", Animated, (args) => {
                if (storage.azureMode && storage.smoothFaster && args[1]) {
                  args[1].duration = 0;
                  args[1].delay = 0;
                }
              })
            );
          }

          if (Animated?.spring) {
            patches.push(
              instead("spring", Animated, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster && Animated?.timing) {
                  return Animated.timing(args[0], {
                    ...args[1],
                    duration: 0,
                    delay: 0
                  });
                }
                return orig(...args);
              })
            );
          }

          if (Animated?.decay) {
            patches.push(
              before("decay", Animated, (args) => {
                if (storage.azureMode && storage.smoothFaster && args[1]) {
                  args[1].velocity = 0;
                }
              })
            );
          }

          if (LayoutAnimation?.configureNext) {
            patches.push(
              instead("configureNext", LayoutAnimation, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster) return;
                return orig(...args);
              })
            );
          }

          if (UIManager?.configureNextLayoutAnimation) {
            patches.push(
              instead("configureNextLayoutAnimation", UIManager, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster) return;
                return orig(...args);
              })
            );
          }

          const ReducedMotion = findByProps("useReducedMotion") || findByProps("isReduceMotionEnabled");
          if (ReducedMotion) {
            const rmKey = ReducedMotion.useReducedMotion ? "useReducedMotion" : "isReduceMotionEnabled";
            patches.push(
              instead(rmKey, ReducedMotion, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster) return true;
                return orig(...args);
              })
            );
          }

          const EmojiAnim = findByProps("canAnimate") || findByProps("shouldAnimateEmoji");
          if (EmojiAnim) {
            const animKey = EmojiAnim.canAnimate ? "canAnimate" : "shouldAnimateEmoji";
            patches.push(
              instead(animKey, EmojiAnim, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster) return false;
                return orig(...args);
              })
            );
          }

          if (Image?.prefetch) {
            patches.push(
              instead("prefetch", Image, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster) return Promise.resolve(true);
                return orig(...args);
              })
            );
          }

          const MediaCache = findByProps("prefetchMedia") || findByProps("preloadMedia") || findByProps("cacheMedia");
          if (MediaCache) {
            for (const fnName of ["prefetchMedia", "preloadMedia", "cacheMedia", "prefetchImage", "prefetchVideo", "prefetchAudio"]) {
              if (typeof MediaCache[fnName] === "function") {
                patches.push(
                  instead(fnName, MediaCache, (args, orig) => {
                    if (storage.azureMode && storage.smoothFaster) return Promise.resolve();
                    return orig(...args);
                  })
                );
              }
            }
          }
                    const PermissionStore = findByStoreName("PermissionStore");
          const PermissionsConst = findByProps("SEND_VOICE_MESSAGES")?.Permissions || findByProps("SEND_VOICE_MESSAGES");
          const SEND_VOICE_PERM = PermissionsConst?.SEND_VOICE_MESSAGES;

          if (PermissionStore?.can && SEND_VOICE_PERM) {
            patches.push(
              instead("can", PermissionStore, (args, orig) => {
                if (storage.azureMode && storage.hideVoiceNote && args[0] === SEND_VOICE_PERM) {
                  return false;
                }
                return orig(...args);
              })
            );
          }

          const VoiceModules = [
            findByProps("canSendVoiceMessage"),
            findByProps("canShowVoiceMessageButton"),
            findByProps("shouldShowVoiceMessageButton"),
            findByProps("isVoiceMessageEnabled"),
            findByProps("startRecording", "stopRecording")
          ].filter(Boolean);

          for (const vMod of VoiceModules) {
            for (const vKey of [
              "canSendVoiceMessage",
              "canShowVoiceMessageButton",
              "shouldShowVoiceMessageButton",
              "isVoiceMessageEnabled",
              "startRecording"
            ]) {
              if (typeof vMod[vKey] === "function") {
                patches.push(
                  instead(vKey, vMod, (args, orig) => {
                    if (storage.azureMode && storage.hideVoiceNote) return false;
                    return orig(...args);
                  })
                );
              }
            }
          }

          if (FluxDispatcher?.dispatch) {
            patches.push(
              instead("dispatch", FluxDispatcher, (args, orig) => {
                const action = args[0];
                if (storage.azureMode && action && typeof action === "object") {
                  if (
                    storage.autoLogin &&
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
                if (!storage.azureMode) return res;
                const props = args[1];
                const children = args[2];

                if (storage.hideVoiceNote && props && typeof props === "object") {
                  const a11y = typeof props.accessibilityLabel === "string" ? props.accessibilityLabel.toLowerCase() : "";
                  const tid = typeof props.testID === "string" ? props.testID.toLowerCase() : "";
                  if (
                    a11y.includes("voice message") ||
                    a11y.includes("record a voice") ||
                    tid.includes("voice-message") ||
                    tid.includes("voice_message") ||
                    tid.includes("record-voice")
                  ) {
                    return null;
                  }
                }

                if (storage.hideBlockedMessages && typeof children === "string") {
                  const lower = children.toLowerCase();
                  if (
                    lower.includes("blocked message") ||
                    lower.includes("ignored message")
                  ) {
                    return null;
                  }
                }

                if (
                  storage.autoRestartOnError &&
                  typeof children === "string" &&
                  children.includes("Something went wrong")
                ) {
                  triggerSafeRestart("Screen error detected");
                }
                return res;
              })
            );
          }

          const handleWindTap = (channelId, messageId) => {
            if (!storage.azureMode || !storage.windMessage || !channelId || !messageId) return false;
            const msg = MessageStore?.getMessage?.(channelId, messageId);
            const me = UserStore?.getCurrentUser?.();
            if (!msg || !me || msg.author?.id !== me.id) return false;

            const now = Date.now();
            if (lastTapId === messageId && now - lastTapTime <= 450) {
              lastTapId = null;
              lastTapTime = 0;
              MessageActions?.deleteMessage?.(channelId, messageId);
              return true;
            }
            lastTapId = messageId;
            lastTapTime = now;
            return false;
          };

          const TapTargets = [
            ReactNative?.NativeModules?.DCDChatManager,
            findByProps("onTapMessage"),
            findByProps("handleTapMessage"),
            findByProps("onPressMessage"),
            findByProps("onMessagePress")
          ].filter(Boolean);

          for (const target of TapTargets) {
            for (const fnName of ["onTapMessage", "handleTapMessage", "onPressMessage", "onMessagePress"]) {
              if (typeof target[fnName] === "function") {
                patches.push(
                  before(fnName, target, (args) => {
                    const ev = args[0]?.nativeEvent || args[0] || {};
                    if (ev?.isLongPress || ev?.longPress) return;
                    const chId = ev?.channelId || ev?.channel_id || ev?.message?.channel_id || args[1];
                    const msgId = ev?.messageId || ev?.message_id || ev?.id || ev?.message?.id || args[2];
                    handleWindTap(chId, msgId);
                  })
                );
              }
            }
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

                if (storage.azureMode && storage.smoothFaster && typeof args[3] === "boolean") {
                  args[3] = false;
                }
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
                if (storage.azureMode && storage.smoothFaster) return null;
                return orig(...args);
              })
            );
          }

          if (MessageActions?.sendMessage) {
            patches.push(
              instead("sendMessage", MessageActions, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster && args[3]) {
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

          if (TypingActions) {
            for (const typingFn of ["startTyping", "sendTyping"]) {
              if (typeof TypingActions[typingFn] === "function") {
                patches.push(
                  instead(typingFn, TypingActions, (args, orig) => {
                    if (storage.azureMode && storage.smoothFaster) return;
                    return orig(...args);
                  })
                );
              }
            }
          }

          if (Analytics?.track) {
            patches.push(
              instead("track", Analytics, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster) return;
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
      forceLoginFn = null;
      if (loginInterval) {
        clearInterval(loginInterval);
        loginInterval = null;
      }
      if (readInterval) {
        clearInterval(readInterval);
        readInterval = null;
      }
      for (const unpatch of patches) {
        if (typeof unpatch === "function") unpatch();
      }
      patches.length = 0;
    }
  };
})();
