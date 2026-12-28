'use client';

import React from 'react';
import { useRouter as useNextRouter, usePathname as useNextPathname, useParams as useNextParams, useSearchParams as useNextSearchParams, redirect } from 'next/navigation';
import NextLink from 'next/link';

// Essential Next.js hooks direct exports
export { redirect };
export const useRouter = useNextRouter;
export const usePathname = useNextPathname;
export const useSearchParams = useNextSearchParams;

// Polyfills for React Router Dom
export const useNavigate = () => {
    const router = useNextRouter();
    return (path: string | number) => {
        if (typeof path === 'number') {
            if (path < 0) router.back();
            else router.forward();
        } else {
            router.push(path);
        }
    };
};

export const useLocation = () => {
    const pathname = useNextPathname();
    const searchParams = useNextSearchParams();
    return {
        pathname: pathname || '',
        search: searchParams?.toString() || '',
        hash: '',
        state: null,
        key: 'default'
    };
};

export const useParams = () => {
    const params = useNextParams();
    return params || {};
};

export const useMatch = (pattern: string) => {
    const pathname = useNextPathname();
    if (!pathname) return null;
    
    // Simple polyfill for /store/:param or /product/:param
    if (pattern.includes(':')) {
        const parts = pattern.split('/').filter(Boolean);
        const pathParts = pathname.split('/').filter(Boolean);
        if (parts.length !== pathParts.length) return null;

        const params: Record<string, string> = {};
        for (let i = 0; i < parts.length; i++) {
            if (parts[i].startsWith(':')) {
                params[parts[i].slice(1)] = pathParts[i];
            } else if (parts[i] !== pathParts[i]) {
                return null;
            }
        }
        return { params };
    }
    return pathname === pattern ? { params: {} } : null;
};

type LinkProps = { to?: string; href?: string } & Omit<React.ComponentProps<typeof NextLink>, 'href'>;

export const Link = React.forwardRef<HTMLAnchorElement, LinkProps>((props, ref) => {
    const { to, href, ...rest } = props;
    return <NextLink href={to || href || '#'} ref={ref} {...rest} />;
});

Link.displayName = 'Link';

export const Routes = ({ children }: { children: React.ReactNode }) => {
    const pathname = useNextPathname() || '/';
    const childrenArray = React.Children.toArray(children);
    const pathParts = pathname.split('/').filter(Boolean);

    /** Un motif (`path`) correspond-il au chemin courant ? */
    const matchesPattern = (pattern: string) => {
        const clean = pattern.startsWith('/') ? pattern : `/${pattern}`;
        const parts = clean.split('/').filter(Boolean);
        if (parts.length !== pathParts.length) return false;
        for (let i = 0; i < parts.length; i++) {
            if (!parts[i].startsWith(':') && parts[i] !== pathParts[i]) return false;
        }
        return true;
    };

    const patternsOf = (path: string | string[] | undefined) =>
        Array.isArray(path) ? path : path ? [path] : [];

    const isIndex = (pathname === '/' || pathname.startsWith('/category/') || pathname === '/products/wholesale');

    const entries = childrenArray
        .filter((child) => React.isValidElement(child))
        .map((child) => child as React.ReactElement<{
            path?: string | string[];
            index?: boolean;
            match?: (pathname: string) => boolean;
        }>);

    // 1. Route d'index, puis motifs statiques : une adresse exacte prime
    // toujours sur un motif dynamique (sinon `/cart` serait capté par
    // `/:storeParam`).
    const indexEntry = entries.find((child) => child.props.index);
    if (indexEntry && isIndex) return <>{indexEntry}</>;

    for (const child of entries) {
        const patterns = patternsOf(child.props.path);
        if (patterns.some((pattern) => !pattern.includes(':') && matchesPattern(pattern))) {
            return <>{child}</>;
        }
    }

    // 2. Motifs dynamiques (`/:storeParam`, `/product/:productId`…).
    // Un motif peut porter un `match` : il tranche les cas où la forme du
    // chemin ne suffit pas (la racine sert les boutiques, mais aussi des vues
    // clientes comme `/cart` ou `/feed`, qui ne sont pas des boutiques).
    for (const child of entries) {
        const patterns = patternsOf(child.props.path);
        const guard = child.props.match;
        if (typeof guard === 'function' && !guard(pathname)) continue;
        if (patterns.some((pattern) => pattern.includes(':') && matchesPattern(pattern))) {
            return <>{child}</>;
        }
    }

    return null;
};

export const Route = (props: {
    element: React.ReactNode;
    path?: string | string[];
    index?: boolean;
    /**
     * Filtre optionnel appliqué aux motifs dynamiques : la route n'est retenue
     * que si la fonction renvoie `true` pour le chemin courant.
     */
    match?: (pathname: string) => boolean;
}) => {
    return <>{props.element}</>;
};
