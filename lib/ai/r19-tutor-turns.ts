type Message = {
  role: "user" | "assistant";
  request_id: string | null;
  message_text: string | null;
};

/** Quoted translations may contain commands; the teacher's own prose should not. */
export function hasTutorDirectiveProse(answer: string) {
  const prose = answer
    .replace(/```[\s\S]*?```|`[^`\n]*`/gu, " ")
    .replace(/"[^"\n]*"|“[^”\n]*”|„[^“\n]*“|«[^»\n]*»/gu, " ")
    .replace(/'[^'\n]+'|‘[^’\n]+’/gu, " ");
  return (
    /(?:^|[^\p{L}])(?:demelisin|söylemelisin|girdiniz|iletiniz|belirtiniz|uygulayınız|kurunuz|yazınız)(?=$|[^\p{L}])/iu.test(
      prose,
    ) ||
    /^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:İşlev|Biçim|İstisna|Karar)(?:\*\*)?\s*:/mu.test(
      prose,
    )
  );
}

/** A saved but unanswered turn does not belong to the next question's context. */
export function completedTutorTurns<T extends Message>(
  messages: T[],
  currentRequest?: string,
) {
  const replies = new Map(
    messages.flatMap((message) =>
      message.role === "assistant" && message.request_id && message.message_text
        ? [[message.request_id, message] as const]
        : [],
    ),
  );
  return messages
    .flatMap((message) => {
      if (
        message.role !== "user" ||
        !message.request_id ||
        message.request_id === currentRequest ||
        !message.message_text
      )
        return [];
      const reply = replies.get(message.request_id);
      return reply ? [[message, reply]] : [];
    })
    .slice(-2)
    .flat();
}
