(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps, findByStoreName } = vendetta.metro;
  const { before, instead } = vendetta.patcher;
  const { storage } = vendetta.plugin;
  const { React, ReactNative } = vendetta.metro.common;
  const { Forms } = vendetta.ui.components;
  const { FormSection, FormSwitchRow, FormDivider, FormRow, FormText } = Forms;

  storage.phoenixMode ??= true;
  storage.fastActions ??= true;
  storage.blockTelemetry ??= true;
  storage.windMessage ??= true;

  const patches = [];
  let lastTapId = null;
  let lastTapTime = 0;

  function PhoenixSettingsPage() {
    const [, forceUpdate] = React.useReducer((x) => x + 1, 0);

    return React.createElement(
      React.Fragment,
      null,
      React.createElement(
        FormSection,
        { title: "Discord Phoenix [Recreation]" },
        React.createElement(FormSwitchRow, {
          label: "Phoenix Core Mode",
          subLabel: "Master toggle for all Phoenix features",
          value: storage.phoenixMode,
          onValueChange: (v) => {
            storage.phoenixMode = v;
            forceUpdate();
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Wind Message (Double-Tap Delete)",
          subLabel: "Double-tap any of your own messages to delete it",
          value: storage.windMessage,
          onValueChange: (v) => {
            storage.windMessage = v;
            forceUpdate();
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Fast Send, Edit & Reactions",
          subLabel: "Skips burst reaction checks and extra send overhead",
          value: storage.fastActions,
          onValueChange: (v) => {
            storage.fastActions = v;
            forceUpdate();
          }
        }),
        React.createElement(FormDivider, null),
        React.createElement(FormSwitchRow, {
          label: "Silent Typing & No Analytics",
          subLabel: "Blocks background telemetry and typing packets",
          value: storage.blockTelemetry,
          onValueChange: (v) => {
            storage.blockTelemetry = v;
            forceUpdate();
          }
        })
      ),
      React.createElement(
        FormSection,
        { title: "Info" },
        React.createElement(FormRow, {
          label: "Author",
          trailing: () => React.createElement(FormText, null, "N...")
        })
      )
    );
  }

  return {
    settings: PhoenixSettingsPage,

    onLoad() {
      setTimeout(() => {
        try {
          const MessageActions = findByProps("sendMessage", "deleteMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");
          const UserStore = findByStoreName("UserStore");
          const MessageStore = findByStoreName("MessageStore");

          // Helper to check double-tap and delete if it's your own message
          const checkWindDelete = (channelId, messageId) => {
            if (!storage.phoenixMode || !storage.windMessage) return false;
            if (!channelId || !messageId) return false;

            const msg = MessageStore?.getMessage?.(channelId, messageId);
            const currentUser = UserStore?.getCurrentUser?.();
            if (!msg || !currentUser || msg.author?.id !== currentUser.id) return false;

            const now = Date.now();
            if (lastTapId === messageId && now - lastTapTime < 400) {
              lastTapId = null;
              lastTapTime = 0;
              MessageActions?.deleteMessage?.(channelId, messageId);
              return true;
            }

            lastTapId = messageId;
            lastTapTime = now;
            return false;
          };

          // 1. Hook Android Native Chat Handler (DCDChatManager / MessagesWrapper)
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
                checkWindDelete(chId, msgId);
              })
            );
          }

          // Fallback hook for React-rendered message rows
          const RowManager = findByProps("handleTapMessageRow", "handleLongPressMessageRow");
          if (RowManager?.handleTapMessageRow) {
            patches.push(
              before("handleTapMessageRow", RowManager, (args) => {
                const msg = args[0]?.message || args[0];
                checkWindDelete(msg?.channel_id, msg?.id);
              })
            );
          }

          // 2. Fast Send & Reactions
          if (MessageActions) {
            patches.push(
              before("sendMessage", MessageActions, (args) => {
                if (!storage.phoenixMode || !storage.fastActions) return;
                if (args[3]) args[3].tts = false;
              })
            );
          }

          if (ReactionActions?.addReaction) {
            patches.push(
              before("addReaction", ReactionActions, (args) => {
                if (!storage.phoenixMode || !storage.fastActions) return;
                if (typeof args[3] === "boolean") args[3] = false;
              })
            );
          }

          // 3. Block Typing & Analytics
          if (TypingActions?.startTyping) {
            patches.push(
              instead("startTyping", TypingActions, (args, orig) => {
                if (storage.phoenixMode && storage.blockTelemetry) return;
                return orig(...args);
              })
            );
          }

          if (Analytics?.track) {
            patches.push(
              instead("track", Analytics, (args, orig) => {
                if (storage.phoenixMode && storage.blockTelemetry) return;
                return orig(...args);
              })
            );
          }

          showToast("Phoenix Rust [Recreation TEST]");
        } catch (e) {
          console.error("[Phoenix Recreation]", e);
        }
      }, 800);
    },

    onUnload() {
      for (const unpatch of patches) {
        if (typeof unpatch === "function") unpatch();
      }
      patches.length = 0;
    }
  };
})();
              
