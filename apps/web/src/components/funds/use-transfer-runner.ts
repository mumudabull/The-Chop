"use client";

// File: apps/web/src/components/funds/use-transfer-runner.ts
// Purpose: runs one deposit or withdrawal (T5) step by step: chop-api asks Imperial to build the sponsored
// transaction, the wallet signs it (the message must come back unchanged), chop-api submits it once, and the runner
// follows its confirmation until Solana confirms it, it fails or expires, or the deadline passes. No step is ever
// retried automatically: Try again starts a fresh build, and a transaction whose outcome is unknown (Solana's answer
// or chop-api's answer to the submit was lost) is followed by its signature, read from the signed bytes before
// submitting, and is never resent or rebuilt. A generation counter makes answers from an abandoned run harmless.

import { useCallback, useEffect, useRef, useState } from "react";
import { FUNDS_COPY } from "@/lib/interface-copy";
import { buildTransfer, readTransferStatus, submitSignedTransfer } from "@/lib/funds/funds-api";
import {
  base64ToBytes,
  bytesToBase64,
  haveSameMessage,
  readTransactionSignature,
} from "@/lib/funds/transaction-bytes";
import {
  CONFIRMATION_DEADLINE_MILLISECONDS,
  CONFIRMATION_POLL_MILLISECONDS,
  EDITING_FLOW,
  describeRequestFailure,
  describeSignFailure,
  describeUnconfirmed,
  isAmbiguousSubmitFailure,
  type TransferFailureView,
  type TransferFlowState,
  type TransferRequest,
  type TransferStep,
} from "@/lib/funds/transfer-flow";
import { signTransactionWithWallet } from "@/lib/wallets/solana-wallets";
import type { SigningWallet } from "@/components/auth/auth-provider";

export interface TransferRunner {
  readonly state: TransferFlowState;
  readonly start: (request: TransferRequest) => void;
  /** Back to the form, keeping nothing in flight. Ignored while a request or the wallet prompt is open. */
  readonly reset: () => void;
  /**
   * Drops the run whatever its step, for a signed-out or switched wallet. Answers that arrive later are ignored;
   * nothing already sent is undone or resent.
   */
  readonly abandon: () => void;
}

export interface TransferRunnerOptions {
  readonly readSigningWallet: () => SigningWallet | null;
  /** Called once a transfer confirms, so balances can be read again. */
  readonly onConfirmed: () => void;
}

function waitFor(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function plainFailure(title: string, detail: string): TransferFailureView {
  return {
    title,
    detail,
    signature: null,
    recovery: "rebuild",
    retryAvailableAtMilliseconds: null,
    sessionEnded: false,
  };
}

export function useTransferRunner({
  readSigningWallet,
  onConfirmed,
}: TransferRunnerOptions): TransferRunner {
  const [state, setState] = useState<TransferFlowState>(EDITING_FLOW);
  const generationRef = useRef(0);
  const onConfirmedRef = useRef(onConfirmed);

  useEffect(() => {
    onConfirmedRef.current = onConfirmed;
  }, [onConfirmed]);

  // A run that outlives the component must not set state afterwards.
  useEffect(
    () => () => {
      generationRef.current += 1;
    },
    [],
  );

  const run = useCallback(
    async (request: TransferRequest, generation: number): Promise<void> => {
      const isCurrent = (): boolean => generation === generationRef.current;
      const fail = (failedStep: TransferStep, failure: TransferFailureView): void => {
        if (isCurrent()) {
          setState({ phase: "failed", request, failedStep, failure });
        }
      };

      const signing = readSigningWallet();
      if (signing === null) {
        fail(
          "preparing",
          plainFailure(FUNDS_COPY.submitFailedTitle, FUNDS_COPY.walletNotConnected),
        );
        return;
      }
      const walletName = signing.signInWallet.name;
      const progress = (
        step: TransferStep,
        signature: string | null,
        outcomeUnknown = false,
      ): void => {
        setState({ phase: "in_progress", step, request, walletName, signature, outcomeUnknown });
      };

      // 1. Imperial builds the sponsored transaction (through chop-api, which checks it). Sent once.
      progress("preparing", null);
      const built = await buildTransfer(request);
      if (!isCurrent()) {
        return;
      }
      if (!built.ok) {
        fail("preparing", describeRequestFailure(built.failure, "build", Date.now()));
        return;
      }
      if (built.data.feePaidBy !== "imperial") {
        // The dialog promised "Network fee: Paid by Imperial"; never ask for a signature that breaks that promise.
        fail("preparing", plainFailure(FUNDS_COPY.buildFailedTitle, FUNDS_COPY.walletWouldPayFee));
        return;
      }

      // 2. The wallet signs. It must hand back the same message; chop-api verifies every signature again.
      progress("awaiting_signature", null);
      const signed = await signTransactionWithWallet(
        signing.signInWallet,
        signing.account,
        base64ToBytes(built.data.transaction),
        built.data.transactionVersion,
        haveSameMessage,
      );
      if (!isCurrent()) {
        return;
      }
      if (!signed.ok) {
        fail("awaiting_signature", describeSignFailure(signed.failure));
        return;
      }
      if (Date.now() >= built.data.submitBeforeMilliseconds) {
        fail(
          "awaiting_signature",
          plainFailure(FUNDS_COPY.submitFailedTitle, FUNDS_COPY.signedTooLate),
        );
        return;
      }

      // 3. chop-api submits it to Solana exactly once. The signature is read from the signed bytes first, so the
      // transfer can be followed even if the answer to this request never arrives.
      const localSignature = readTransactionSignature(signed.signedTransaction);
      if (localSignature === null) {
        fail(
          "awaiting_signature",
          plainFailure(FUNDS_COPY.submitFailedTitle, FUNDS_COPY.transactionAltered),
        );
        return;
      }
      progress("submitting", localSignature);
      const submitted = await submitSignedTransfer(bytesToBase64(signed.signedTransaction));
      if (!isCurrent()) {
        return;
      }
      let signature: string;
      let outcomeUnknown: boolean;
      if (submitted.ok) {
        signature = submitted.data.signature;
        outcomeUnknown = submitted.data.outcome === "outcome_unknown";
      } else if (isAmbiguousSubmitFailure(submitted.failure)) {
        // It may have been sent: follow it by signature and never offer a rebuild that could move funds twice.
        signature = localSignature;
        outcomeUnknown = true;
      } else {
        fail("submitting", describeRequestFailure(submitted.failure, "submit", Date.now()));
        return;
      }

      // 4. Follow the signature until Solana confirms, fails or expires it, or the deadline passes. Reads only.
      progress("confirming", signature, outcomeUnknown);
      const deadline = Date.now() + CONFIRMATION_DEADLINE_MILLISECONDS;
      while (Date.now() < deadline) {
        const status = await readTransferStatus(signature);
        if (!isCurrent()) {
          return;
        }
        if (status.ok) {
          if (status.data.state === "confirmed") {
            setState({ phase: "succeeded", request, signature });
            onConfirmedRef.current();
            return;
          }
          if (status.data.state === "failed" || status.data.state === "expired") {
            fail("confirming", describeUnconfirmed(status.data.state, signature));
            return;
          }
        }
        // Pending, or the status read itself failed: keep following until the deadline.
        await waitFor(CONFIRMATION_POLL_MILLISECONDS);
        if (!isCurrent()) {
          return;
        }
      }
      fail("confirming", describeUnconfirmed("deadline_passed", signature));
    },
    [readSigningWallet],
  );

  const start = useCallback(
    (request: TransferRequest): void => {
      if (state.phase === "in_progress") {
        return;
      }
      generationRef.current += 1;
      void run(request, generationRef.current);
    },
    [run, state.phase],
  );

  const reset = useCallback((): void => {
    if (state.phase === "in_progress" && state.step !== "confirming") {
      return;
    }
    // Stops following a confirmation too; the transaction itself is unaffected and balances refresh on their own.
    generationRef.current += 1;
    setState(EDITING_FLOW);
  }, [state]);

  const abandon = useCallback((): void => {
    generationRef.current += 1;
    setState(EDITING_FLOW);
  }, []);

  return { state, start, reset, abandon };
}
