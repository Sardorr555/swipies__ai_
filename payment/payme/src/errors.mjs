const messages = {
  [-32300]: ['Требуется POST', 'POST talab qilinadi', 'POST required'],
  [-32700]: ['Некорректный JSON', 'JSON xatosi', 'Invalid JSON'],
  [-32600]: ['Некорректный запрос', "Noto'g'ri so'rov", 'Invalid request'],
  [-32601]: ['Метод не найден', 'Usul topilmadi', 'Method not found'],
  [-32504]: ['Недостаточно привилегий', 'Ruxsat yetarli emas', 'Insufficient privileges'],
  [-32400]: ['Внутренняя ошибка', 'Ichki xato', 'Internal error'],
  [-31001]: ['Неверная сумма', "Noto'g'ri summa", 'Incorrect amount'],
  [-31003]: ['Транзакция не найдена', 'Tranzaksiya topilmadi', 'Transaction not found'],
  [-31008]: ['Невозможно выполнить операцию', "Amalni bajarib bo'lmaydi", 'Operation not allowed'],
  [-31050]: ['Заказ не найден', 'Buyurtma topilmadi', 'Order not found']
};
export class RpcError extends Error {
  constructor(code, data) { super(messages[code]?.[2] || 'Error'); this.code = code; this.data = data; }
  toJSON() {
    const [ru, uz, en] = messages[this.code] || messages[-32400];
    return { code: this.code, message: { ru, uz, en }, ...(this.data === undefined ? {} : { data: this.data }) };
  }
}
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const rpcAssert = (condition, code = -32600, data) => { if (!condition) throw new RpcError(code, data); };
