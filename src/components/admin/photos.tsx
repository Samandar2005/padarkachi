"use client";

import Image from "next/image";
import { useRef } from "react";
import { MAX_IMAGE_BYTES } from "@/lib/photo";
import { messages } from "@/messages";
import type { UploadedImage } from "@/server/admin-types";
import styles from "./admin.module.css";
import { noAnswer, readAnswer, type Answer } from "./api";
import { MAX_PHOTOS, type PhotoForm } from "./product-model";

const text = messages.admin.product;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
/** A large photo on a slow phone network needs this long at most. */
const UPLOAD_TIMEOUT = 180_000;

type Change = (next: (photos: PhotoForm[]) => PhotoForm[]) => void;

// XMLHttpRequest, because `fetch` cannot tell how much has been sent.
function upload(
  request: XMLHttpRequest,
  file: File,
  onProgress: (percent: number) => void,
): Promise<Answer<UploadedImage>> {
  return new Promise((resolve) => {
    request.open("POST", "/api/admin/images");
    request.setRequestHeader("Content-Type", file.type);
    request.timeout = UPLOAD_TIMEOUT;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onload = () => {
      try {
        resolve(readAnswer(request.status, JSON.parse(request.responseText)));
      } catch {
        resolve(noAnswer(request.status));
      }
    };
    request.onerror = request.ontimeout = () => resolve(noAnswer());
    request.send(file);
  });
}

export function Photos({
  photos,
  onChange,
  error,
}: {
  photos: PhotoForm[];
  onChange: Change;
  error?: string;
}) {
  const requests = useRef(new Map<string, XMLHttpRequest>());

  const patch = (key: string, next: Partial<PhotoForm>) =>
    onChange((list) =>
      list.map((photo) => (photo.key === key ? { ...photo, ...next } : photo)),
    );

  async function send(key: string, file: File) {
    const request = new XMLHttpRequest();
    requests.current.set(key, request);
    patch(key, { status: "uploading", progress: 0, error: undefined });
    const answer = await upload(request, file, (progress) =>
      patch(key, { progress }),
    );
    if (answer.ok) {
      patch(key, { status: "done", path: answer.data.path });
    } else {
      patch(key, {
        status: "failed",
        error:
          answer.error.status === 401
            ? messages.admin.signInAgain
            : answer.error.message,
      });
    }
  }

  function add(files: File[]) {
    const room = MAX_PHOTOS - photos.length;
    const added: PhotoForm[] = files.slice(0, room).map((file) => {
      // The server stops reading a file that is too large, and the browser may
      // then report a lost connection instead of the reason.
      const problem = !TYPES.includes(file.type)
        ? text.badType
        : file.size > MAX_IMAGE_BYTES
          ? messages.errors.image_too_large
          : undefined;
      return {
        key: crypto.randomUUID(),
        path: null,
        preview: URL.createObjectURL(file),
        file: problem ? undefined : file,
        status: problem ? "failed" : "uploading",
        progress: 0,
        error: problem,
      };
    });
    onChange((list) => [...list, ...added]);
    for (const { key, file } of added) if (file) void send(key, file);
  }

  function remove({ key, preview }: PhotoForm) {
    requests.current.get(key)?.abort();
    if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
    onChange((list) => list.filter((photo) => photo.key !== key));
  }

  function move(index: number, step: -1 | 1) {
    onChange((list) => {
      const next = [...list];
      const [photo] = next.splice(index, 1);
      if (photo) next.splice(index + step, 0, photo);
      return next;
    });
  }

  return (
    <fieldset className={styles.group}>
      <legend className="group-name">{text.photos}</legend>
      {photos.length > 0 && (
        <ul className={styles.photos}>
          {photos.map((photo, index) => (
            <li key={photo.key}>
              <Image
                src={photo.preview}
                alt={text.photo(index + 1)}
                width={240}
                height={240}
                unoptimized
              />
              <p className="small" role="status">
                {photo.status === "uploading" && text.uploading(photo.progress)}
                {photo.status === "done" && index === 0 && <b>{text.main}</b>}
              </p>
              {photo.status === "uploading" && (
                <progress max={100} value={photo.progress} />
              )}
              {photo.status === "failed" && (
                <p className="error" role="alert">
                  {text.uploadFailed}: {photo.error}
                </p>
              )}
              {photo.status === "failed" && photo.file && (
                <button
                  type="button"
                  className="btn btn-line btn-small"
                  onClick={() => photo.file && void send(photo.key, photo.file)}
                >
                  {text.photoRetry}
                </button>
              )}
              <div className={styles.photoButtons}>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={text.photoEarlier(index + 1)}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  ←
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={text.photoLater(index + 1)}
                  disabled={index === photos.length - 1}
                  onClick={() => move(index, 1)}
                >
                  →
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={text.photoRemove(index + 1)}
                  onClick={() => remove(photo)}
                >
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {photos.length < MAX_PHOTOS && (
        <label className="btn btn-line">
          {text.addPhotos}
          <input
            type="file"
            className="sr-only"
            accept={TYPES.join(",")}
            multiple
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              add([...(event.target.files ?? [])]);
              // So that the same file can be picked again.
              event.target.value = "";
            }}
          />
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="help">{text.photosHelp}</p>
    </fieldset>
  );
}
