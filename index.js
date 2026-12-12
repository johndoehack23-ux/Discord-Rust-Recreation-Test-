(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByStoreName } = vendetta.metro;
  const { before, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React, ReactNative, clipboard } = vendetta.metro.common;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormInput } = Forms;

  const DEFAULTS = {
    azureMode: true,
    autoLogin: false,
    savedToken: "",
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

  const patches = [];
  let loginInterval = null;
  let lastTapId = null;
  let lastTapTime = 0;

  function AzureSettingsPage() {
    const [, forceUpdate] = React.useReducer((x) => x + 1, 0);

    const toggle = (key, label, subLabel) =>
      React.createElement(FormSwitchRow, {
        label,
        subLabel,
        value: storage[key],
        onValueChange: (v) => {
          storage[key] = v;
          forceUpdate();
        }
      });

    return React.createElement(
      React.Fragment,
      null,
      React.createElement(
        FormSection,
        { title: "Auto-Login" },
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
          }
        })
      ),
val) {
        React.createElement(
        FormSection,
        { title: "Azure Core & Gestures" },
        toggle("azureMode", "Azure Core Mode", "Master toggle for all Azure features"),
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
          const LoginActions = findByProps("loginToken");
          const MessageActions = findByProps("sendMessage", "deleteMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");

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
      if (loginInterval) {
        clearInterval(loginInterval);
        loginInterval = null;
      }
      for (const unpatch of patches) {
        if (typeof unpatch === "function") unpatch();
      }
      patches.length = 0;
    }
  };
})();
                
