import { useEffect, useState } from "react";

function useAuthenticatedAssetUrl(path: string | null | undefined): string | null {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!path) {
      setObjectUrl(null);
      return;
    }

    let active = true;
    let createdUrl: string | null = null;

    fetch(`/api/storage${path}`)
      .then((response) => {
        if (!response.ok) throw new Error(`Asset request failed (${response.status})`);
        return response.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (active) setObjectUrl(null);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [path]);

  return objectUrl;
}

type AuthenticatedImageProps = Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  path: string | null | undefined;
  fallback?: React.ReactNode;
};

export function AuthenticatedImage({ path, fallback = null, ...props }: AuthenticatedImageProps) {
  const src = useAuthenticatedAssetUrl(path);
  if (!src) return <>{fallback}</>;
  return <img {...props} src={src} />;
}

type AuthenticatedAssetLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  path: string | null | undefined;
  children: React.ReactNode;
};

export function AuthenticatedAssetLink({
  path,
  children,
  ...props
}: AuthenticatedAssetLinkProps) {
  const href = useAuthenticatedAssetUrl(path);
  if (!href) return <>{children}</>;
  return (
    <a {...props} href={href}>
      {children}
    </a>
  );
}
