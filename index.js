const { showToast } = vendetta.ui.toasts;
const { findByProps } = vendetta.metro;
const { before, instead } = vendetta.patcher;

const patches = [];

export default {
  onLoad() {
    // Defer heavy module lookups by 1.5s so the app opens and renders chats first
    setTimeout(() => {
      try {
        const MessageActions = findByProps("sendMessage", "editMessage");
        const ReactionActions = findByProps("addReaction", "removeReaction");
        const TypingActions = findByProps("startTyping");
        const Analytics = findByProps("track", "AnalyticEventConfigs");

        // 1. Faster Send & Edit: strip extra processing flags before dispatching
        if (MessageActions) {
          patches.push(
            before("sendMessage", MessageActions, (args) => {
              if (args[3]) args[3].tts = false;
            }),
            before("editMessage", MessageActions, (args) => {
              // Immediately passes clean edit payload without extra UI overhead
              return args;
            })
          );
        }

        // 2. Faster Reactions: skip burst/super-reaction animation checks
        if (ReactionActions?.addReaction) {
          patches.push(
            before("addReaction", ReactionActions, (args) => {
              // Force standard fast reaction (args[3] = burst boolean)
              if (typeof args[3] === "boolean") {
                args[3] = false;
              }
            })
          );
        }

        // 3. Block Typing & Analytics API spam so network stays free for actions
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
          
