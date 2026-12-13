// Provisional catalog. Keep amounts aligned with the two sandbox prices.
export const premium = {
  voiceMinutesPerMonth: 60,
  currency: "EUR",
  plans: {
    monthly: { label: "Aylık", amount: 9.99, unit: "ay" },
    yearly: { label: "Yıllık", amount: 99.99, unit: "yıl" },
  },
} as const;
export type Plan = keyof typeof premium.plans;
