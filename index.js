(() => {
  const { showToast } = vendetta.ui.toasts;
  const { findByProps } = vendetta.metro;
  const { before, instead } = vendetta.patcher;

  const patches = [];

  return {
    onLoad() {
      setTimeout(() => {
        try {
          const MessageActions = findByProps("sendMessage", "editMessage");
          const ReactionActions = findByProps("addReaction", "removeReaction");
          const TypingActions = findByProps("startTyping");
          const Analytics = findByProps("track", "AnalyticEventConfigs");

          if (MessageActions) {
            patches.push(
              before("sendMessage", MessageActions, (args) => {
                if (args[3]) args[3].tts = false;
              })
            );
          }

          if (ReactionActions?.addReaction) {
            patches.push(
              before("addReaction", ReactionActions, (args) => {
                if (typeof args[3] === "boolean") {
                  args[3] = false;
                }
              })
            );
          }

          if (TypingActions?.startTyping) {
            patches.push(instead("startTyping", TypingActions, () => {}));
          }

          if (Analytics?.track) {
            patches.push(instead("track", Analytics, () => {}));
          }

          showToast("Discord Phoenix [Recreation] active");
        } catch (e) {
          console.error("[Phoenix Recreation]", e);
        }
      }, 1500);
    },

    onUnload() {
      for (const unpatch of patches) {
        unpatch();
      }
      patches.length = 0;
    }
  };
})();
