"use client"
import { createContext, useContext, useMemo } from "react"
import { useSearchParams } from "next/navigation";

const QueryContext = createContext();
export function QueryProvider({ children }) {
    const searchParams = useSearchParams();
    // one object per address, not per render, so the pages that read it do not draw again for nothing (Dec 2026)
    const queryParams = useMemo(() => Array.from(searchParams.keys()).reduce((a, key) => {
        const values = searchParams.getAll(key);
        a[key] = values.length === 1 ? values[0] : values;
        return a;
    }, {}), [searchParams])
    return <QueryContext.Provider value={ queryParams }>{ children }</QueryContext.Provider>
}
export function useQuery() {
    return useContext(QueryContext);
}