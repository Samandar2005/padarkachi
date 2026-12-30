import type { ReactNode } from "react";
import { messages } from "@/messages";
import type { ApiError } from "./api";
import { SignInAgain } from "./sign-in-again";

const text = messages.admin;

/** Why something was not done. After a 401 the work on screen stays. */
export function ErrorNote({
  error,
  children,
}: {
  error: ApiError;
  children?: ReactNode;
}) {
  return (
    <div className="note note-bad" role="alert" tabIndex={-1} data-focus="notice">
      {error.status === 401 ? (
        <>
          <p>{text.signInAgain}</p>
          <SignInAgain />
        </>
      ) : (
        <p>{error.message}</p>
      )}
      {children}
    </div>
  );
}
