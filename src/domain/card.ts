const CARD_NUMBER_PATTERN = /^\d{16}$/;

export function isValidCardNumber(cardNumber: string): boolean {
  return CARD_NUMBER_PATTERN.test(cardNumber);
}
