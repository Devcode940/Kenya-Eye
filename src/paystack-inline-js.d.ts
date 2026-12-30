declare module "@paystack/inline-js" {
  export interface PaystackTransaction {
    reference?: string;
    trxref?: string;
    status?: string;
    message?: string;
  }

  export interface PaystackError {
    message?: string;
  }

  export interface PaystackCallbacks {
    onSuccess?: (transaction: PaystackTransaction) => void;
    onCancel?: () => void;
    onError?: (error: PaystackError) => void;
  }

  export interface PaystackCheckoutOptions extends PaystackCallbacks {
    /** A transaction initialized by the server; no client-side payment fields. */
    accessCode: string;
  }

  export default class PaystackPop {
    checkout(options: PaystackCheckoutOptions): Promise<unknown>;
    resumeTransaction(accessCode: string, callbacks?: PaystackCallbacks): unknown;
  }
}
