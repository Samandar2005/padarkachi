import Image from "next/image";

/** The wrapped moon. To change the logo, replace design/logo/belgi.svg. */
export function Logo({ size = 44 }: { size?: number }) {
  return (
    <span className="logo">
      <Image src="/logo.svg" alt="" width={size} height={size} loading="eager" />
      PADARKA UZ
    </span>
  );
}
