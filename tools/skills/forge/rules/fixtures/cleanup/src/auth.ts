export const login = (u: string, p: string): Promise<Response> => fetch("/api/login", { method: "POST", body: JSON.stringify({ u, p }) })
