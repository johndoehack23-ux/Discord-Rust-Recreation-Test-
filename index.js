(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByStoreName } = vendetta.metro;
  const { before, after, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React, ReactNative, clipboard } = vendetta.metro.common;
  const { ScrollView, View, Text, TouchableOpacity, Animated, LayoutAnimation, UIManager, Image } = ReactNative;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormInput, FormRow } = Forms;

  const DEFAULTS = {
    azureMode: true,
    antiLogout: true,
    autoLogin: true,
    savedToken: "",
    onlineStatus: "online",
    autoOnline: false,
    customStatus: "",
    readAllMessages: true,
    autoRestartOnError: true,
    lastAutoRestart: 0,
    smoothFaster: true,
    hideVoiceNote: true,
    windMessage: true,
    tapToCopy: true,
    hideActiveNow: false
  };

  for (const [k, v] of Object.entries(DEFAULTS)) {
    storage[k] ??= v;
  }

  const GALAXY_THEME_ID = "azure-galaxy-main-theme";

  const GALAXY_SEMANTIC = {
    BACKGROUND_PRIMARY: "#070514",
    BACKGROUND_SECONDARY: "#0D0A22",
    BACKGROUND_SECONDARY_ALT: "#120E2E",
    BACKGROUND_TERTIARY: "#04030C",
    BACKGROUND_ACCENT: "#261B54",
    BACKGROUND_FLOATING: "#140F33",
    BACKGROUND_MOBILE_PRIMARY: "#070514",
    BACKGROUND_MOBILE_SECONDARY: "#0D0A22",
    BACKGROUND_MODIFIER_HOVER: "#1B1542",
    BACKGROUND_MODIFIER_ACTIVE: "#251D59",
    BACKGROUND_MODIFIER_SELECTED: "#2E246E",
    BACKGROUND_MODIFIER_ACCENT: "#231B4F",
    CHAT_BACKGROUND: "#070514",
    CHAT_INPUT_CONTAINER_BACKGROUND: "#120E2E",
    CHANNELTEXTAREA_BACKGROUND: "#120E2E",
    CARD_PRIMARY_BG: "#110D2B",
    CARD_SECONDARY_BG: "#161138",
    BG_BASE_PRIMARY: "#070514",
    BG_BASE_SECONDARY: "#0D0A22",
    BG_BASE_TERTIARY: "#04030C",
    BG_MOD_FAINT: "#130F30",
    BG_MOD_SUBTLE: "#1B1542",
    BG_MOD_STRONG: "#282061",
    TEXT_NORMAL: "#F3F0FF",
    TEXT_MUTED: "#9E95C7",
    TEXT_LINK: "#38BDF8",
    HEADER_PRIMARY: "#FFFFFF",
    HEADER_SECONDARY: "#C4B5FD",
    CHANNELS_DEFAULT: "#A59AD1",
    CHANNEL_ICON: "#8B5CF6",
    INTERACTIVE_NORMAL: "#C4B5FD",
    INTERACTIVE_HOVER: "#EDE9FE",
    INTERACTIVE_ACTIVE: "#FFFFFF",
    INTERACTIVE_MUTED: "#52497A"
  };

  const GALAXY_RAW = {
    BRAND_500: "#8B5CF6",
    BRAND_560: "#7C3AED",
    BRAND_600: "#6D28D9",
    PRIMARY_600: "#070514",
    PRIMARY_630: "#0D0A22",
    PRIMARY_660: "#120E2E",
    PRIMARY_700: "#04030C",
    PRIMARY_800: "#030208"
  };
    const STATUS_OPTIONS = [
    { label: "Online", value: "online" },
    { label: "Idle", value: "idle" },
    { label: "DND", value: "dnd" }
  ];

  const patches = [];
  let loginInterval = null;
  let readInterval = null;
  let syncPresenceFn = null;
  let forceLoginFn = null;
  let restartScheduled = false;
  let manualLogoutAllowed = false;
  let lastLoginAttempt = 0;
  let lastTapId = null;
  let lastTapTime = 0;
  let lastCopyId = null;
  let lastCopyTime = 0;

  let customWs = null;
  let customHeartbeat = null;
  let customReconnectTimeout = null;
  let lastSeq = null;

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
      STATUS_OPTIONS.find((opt) => opt.value === storage.onlineStatus)?.label || "Online";

    return React.createElement(
      ScrollView,
      { style: { flex: 1, backgroundColor: "#070514" }, contentContainerStyle: { paddingBottom: 48 } },
      React.createElement(
        FormSection,
        { title: "Session Bypass & 24/7 Presence" },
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
            if (storage.autoOnline && syncPresenceFn) syncPresenceFn(true);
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
                    if (syncPresenceFn) syncPresenceFn(true);
                  },
                  style: {
                    paddingVertical: 10,
                    paddingHorizontal: 14,
                    marginVertical: 2,
                    borderRadius: 8,
                    backgroundColor: isSelected ? "rgba(139, 92, 246, 0.28)" : "rgba(255, 255, 255, 0.05)"
                  }
                },
                React.createElement(
                  Text,
                  {
                    style: {
                      color: isSelected ? "#A78BFA" : "#F3F0FF",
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
        toggle("autoOnline", "Auto-Online (24/7 Gateway)", "Runs a dedicated WebSocket session + syncs Online/Idle/DND 24/7", (enabled) => {
          if (syncPresenceFn) syncPresenceFn(true, enabled);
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
        { title: "Performance & Core" },
        toggle("azureMode", "Azure Core Mode", "Master toggle for all Azure features"),
        React.createElement(FormDivider, null),
        toggle("smoothFaster", "Smooth Faster", "Makes it more Optimized + Faster"),
        React.createElement(FormDivider, null),
        toggle("hideVoiceNote", "Hide Voice Note Button", "Removes the microphone voice message button from the chat bar"),
        React.createElement(FormDivider, null),
        toggle("readAllMessages", "Read All Messages", "Marks all DM and server messages as read every 10 seconds"),
        React.createElement(FormDivider, null),
        toggle("autoRestartOnError", "Auto-Restart on Error", "Reloads app if message sending fails or 'Something went wrong' appears"),
        React.createElement(FormDivider, null),
        toggle("windMessage", "Wind Message (Instant Double-Tap Delete)", "Zero-delay double-tap on your own messages to delete instantly"),
        React.createElement(FormDivider, null),
        toggle("tapToCopy", "Quick-Copy Message Content (1-Tap)", "Tap once on other users' messages to copy text to clipboard")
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
              color: "#A78BFA",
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
              color: "#9E95C7",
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
      const applyGalaxyTheme = () => {
        try {
          const ColorModule =
            findByProps("resolveSemanticColor") ||
            findByProps("semanticColors", "rawColors");

          if (ColorModule?.resolveSemanticColor) {
            patches.push(
              instead("resolveSemanticColor", ColorModule, (args, orig) => {
                const colorObj = args[1];
                const key =
                  typeof colorObj === "string"
                    ? colorObj
                    : colorObj?.key || colorObj?.name;
                if (key && GALAXY_SEMANTIC[key]) {
                  return GALAXY_SEMANTIC[key];
                }
                return orig(...args);
              })
            );
          }

          if (ColorModule?.rawColors) {
            for (const [rawKey, rawVal] of Object.entries(GALAXY_RAW)) {
              if (ColorModule.rawColors[rawKey]) {
                ColorModule.rawColors[rawKey] = rawVal;
              }
            }
          }

          const ThemeManager = window?.bunny?.themes || vendetta?.themes;
          if (ThemeManager?.themes) {
            const semanticMapped = {};
            for (const [k, v] of Object.entries(GALAXY_SEMANTIC)) {
              semanticMapped[k] = [v, v];
            }
            ThemeManager.themes[GALAXY_THEME_ID] = {
              id: GALAXY_THEME_ID,
              selected: true,
              data: {
                name: "Azure Galaxy",
                description: "Built-in Galaxy theme for Azure",
                authors: [{ name: "figure1" }],
                semanticColors: semanticMapped,
                rawColors: GALAXY_RAW,
                spec: 2
              }
            };
            if (typeof ThemeManager.selectTheme === "function") {
              ThemeManager.selectTheme(ThemeManager.themes[GALAXY_THEME_ID]);
            }
          }
        } catch (themeErr) {
          console.error("[Azure BETA V0.5] Galaxy theme error:", themeErr);
        }
      };

      applyGalaxyTheme();

      setTimeout(() => {
        try {
          const MessageStore = findByStoreName("MessageStore");
          const UserStore = findByStoreName("UserStore");
          const AuthStore = findByStoreName("AuthenticationStore");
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
          const ProtoSettings = findByProps("PreloadedUserSettingsActionCreators")?.PreloadedUserSettingsActionCreators;
          const LegacySettings =
            findByProps("updateRemoteSettings") ||
            findByProps("setStatus", "setCustomStatus");
                      const applyClientStatusSettings = () => {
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
          };

          const stopGatewaySocket = () => {
            if (customReconnectTimeout) {
              clearTimeout(customReconnectTimeout);
              customReconnectTimeout = null;
            }
            if (customHeartbeat) {
              clearInterval(customHeartbeat);
              customHeartbeat = null;
            }
            if (customWs) {
              try {
                customWs.onclose = null;
                customWs.close();
              } catch (_) {}
              customWs = null;
            }
            lastSeq = null;
          };

          const buildPresencePayload = () => {
            const targetStatus = storage.onlineStatus || "online";
            const parsed = parseCustomStatus(storage.customStatus);
            const activities = [];
            if (parsed && (parsed.text || parsed.emoji_name)) {
              activities.push({
                name: "Custom Status",
                type: 4,
                state: parsed.text || "",
                emoji: parsed.emoji_name ? { name: parsed.emoji_name } : null
              });
            }
            return {
              status: targetStatus,
              since: 0,
              activities,
              afk: false
            };
          };

          const sendGatewayPresence = () => {
            applyClientStatusSettings();
            if (customWs && customWs.readyState === 1) {
              try {
                customWs.send(
                  JSON.stringify({
                    op: 3,
                    d: buildPresencePayload()
                  })
                );
              } catch (_) {}
            }
          };

          const startGatewaySocket = (notify = false) => {
            applyClientStatusSettings();

            if (!storage.azureMode || !storage.autoOnline) {
              stopGatewaySocket();
              if (notify) showToast(`Azure [BETA V0.5]: Status set to ${(storage.onlineStatus || "online").toUpperCase()}`);
              return;
            }

            const token = cleanToken(storage.savedToken) || cleanToken(AuthStore?.getToken?.() || TokenManager?.getToken?.());
            if (!token) {
              if (notify) showToast("Azure [BETA V0.5]: Paste your token first");
              return;
            }

            if (customWs && customWs.readyState === 1) {
              sendGatewayPresence();
              if (notify) showToast(`Azure [BETA V0.5]: Status locked to ${(storage.onlineStatus || "online").toUpperCase()}`);
              return;
            }

            stopGatewaySocket();

            try {
              const ws = new WebSocket("wss://gateway.discord.gg/?v=9&encoding=json");
              customWs = ws;

              ws.onmessage = (event) => {
                try {
                  const payload = JSON.parse(event.data);
                  const { op, d, s, t } = payload;
                  if (s !== null && s !== undefined) lastSeq = s;

                  if (op === 10 && d?.heartbeat_interval) {
                    if (customHeartbeat) clearInterval(customHeartbeat);
                    customHeartbeat = setInterval(() => {
                      if (ws.readyState === 1) {
                        ws.send(JSON.stringify({ op: 1, d: lastSeq }));
                        sendGatewayPresence();
                      }
                    }, d.heartbeat_interval);

                    ws.send(
                      JSON.stringify({
                        op: 2,
                        d: {
                          token,
                          properties: {
                            $os: "Linux",
                            $browser: "Discord Android",
                            $device: "Discord Android"
                          },
                          presence: buildPresencePayload(),
                          compress: false
                        }
                      })
                    );
                  } else if (op === 1) {
                    if (ws.readyState === 1) {
                      ws.send(JSON.stringify({ op: 1, d: lastSeq }));
                    }
                  } else if (t === "READY") {
                    sendGatewayPresence();
                    if (notify) {
                      showToast(`Azure [BETA V0.5]: 24/7 ${(storage.onlineStatus || "online").toUpperCase()} active`);
                    }
                  }
                } catch (_) {}
              };

              ws.onclose = (ev) => {
                if (customHeartbeat) {
                  clearInterval(customHeartbeat);
                  customHeartbeat = null;
                }
                customWs = null;
                if (ev?.code === 4004) {
                  showToast("Azure [BETA V0.5]: Invalid token for 24/7 Gateway");
                  return;
                }
                if (storage.azureMode && storage.autoOnline) {
                  customReconnectTimeout = setTimeout(() => startGatewaySocket(false), 5000);
                }
              };

              ws.onerror = () => {
                try {
                  ws.close();
                } catch (_) {}
              };
            } catch (err) {
              console.error("[Azure BETA V0.5] Gateway WS error:", err);
            }
          };

          syncPresenceFn = (notify = false, enabledState = storage.autoOnline) => {
            if (!enabledState || !storage.autoOnline) {
              stopGatewaySocket();
              applyClientStatusSettings();
              if (notify) showToast(`Azure [BETA V0.5]: Status set to ${(storage.onlineStatus || "online").toUpperCase()}`);
            } else {
              startGatewaySocket(notify);
            }
          };

          if (storage.azureMode && storage.autoOnline) {
            startGatewaySocket(false);
          }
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

          const GiftModules = [
            findByProps("canShowGiftButton"),
            findByProps("shouldShowGiftButton"),
            findByProps("showGiftButton"),
            findByProps("getChatInputActions"),
            findByProps("useChatInputActions")
          ].filter(Boolean);

          for (const mod of GiftModules) {
            for (const key of ["canShowGiftButton", "shouldShowGiftButton", "showGiftButton"]) {
              if (typeof mod[key] === "function") {
                patches.push(
                  instead(key, mod, (args, orig) => {
                    if (storage.azureMode && storage.smoothFaster) return false;
                    return orig(...args);
                  })
                );
              }
            }
          }

          const VoiceModules = [
            findByProps("canSendVoiceMessage"),
            findByProps("canShowVoiceMessageButton"),
            findByProps("shouldShowVoiceMessageButton"),
            findByProps("isVoiceMessageEnabled")
          ].filter(Boolean);

          for (const vMod of VoiceModules) {
            for (const vKey of [
              "canSendVoiceMessage",
              "canShowVoiceMessageButton",
              "shouldShowVoiceMessageButton",
              "isVoiceMessageEnabled"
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
                if (!storage.azureMode) return res;
                const props = args[1];
                const children = args[2];

                if (storage.smoothFaster && props && typeof props === "object") {
                  const a11y = typeof props.accessibilityLabel === "string" ? props.accessibilityLabel.toLowerCase() : "";
                  const tid = typeof props.testID === "string" ? props.testID.toLowerCase() : "";
                  if (
                    a11y.includes("send a gift") ||
                    a11y === "gift" ||
                    tid.includes("gift-button") ||
                    tid.includes("gift_button") ||
                    props.showGiftButton === true ||
                    props.canShowGiftButton === true
                  ) {
                    if (a11y.includes("gift") || tid.includes("gift")) {
                      return null;
                    }
                    props.showGiftButton = false;
                    props.canShowGiftButton = false;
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

          const handleSingleTap = (channelId, messageId, fallbackContent = "") => {
            if (!storage.azureMode || !channelId || !messageId) return false;
            const msg = MessageStore?.getMessage?.(channelId, messageId);
            const me = UserStore?.getCurrentUser?.();
            const authorId = msg?.author?.id;
            const textToCopy = msg?.content || fallbackContent;
            const now = Date.now();

            if (me && authorId === me.id && storage.windMessage) {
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

            if ((!me || authorId !== me.id) && storage.tapToCopy && textToCopy) {
              if (lastCopyId === messageId && now - lastCopyTime < 600) return true;
              lastCopyId = messageId;
              lastCopyTime = now;
              if (clipboard?.setString) {
                clipboard.setString(textToCopy);
                showToast("Copied message");
              }
              return true;
            }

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
                    const content = ev?.content || ev?.message?.content || "";
                    handleSingleTap(chId, msgId, content);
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

          if (TypingActions?.startTyping) {
            patches.push(
              instead("startTyping", TypingActions, (args, orig) => {
                if (storage.azureMode && storage.smoothFaster) return;
                return orig(...args);
              })
            );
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
      syncPresenceFn = null;
      forceLoginFn = null;
      try {
        const ThemeManager = window?.bunny?.themes || vendetta?.themes;
        if (ThemeManager?.themes?.[GALAXY_THEME_ID]) {
          delete ThemeManager.themes[GALAXY_THEME_ID];
        }
      } catch (_) {}
      if (customReconnectTimeout) {
        clearTimeout(customReconnectTimeout);
        customReconnectTimeout = null;
      }
      if (customHeartbeat) {
        clearInterval(customHeartbeat);
        customHeartbeat = null;
      }
      if (customWs) {
        try {
          customWs.onclose = null;
          customWs.close();
        } catch (_) {}
        customWs = null;
      }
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
