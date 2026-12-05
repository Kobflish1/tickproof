import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface DetectedSolanaProvider {
  id: "phantom" | "solflare" | "standard";
  name: string;
  isConnected?: boolean;
  publicKey?: { toBase58(): string; toString(): string } | null;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{
    publicKey?: { toBase58(): string; toString(): string };
  }>;
  disconnect: () => Promise<void>;
  signTransaction?: (tx: unknown) => Promise<unknown>;
  signAndSendTransaction?: (
    tx: unknown,
    opts?: { skipPreflight?: boolean; preflightCommitment?: string }
  ) => Promise<{ signature: string } | string>;
}

interface StandardWalletAccount {
  address: string;
  publicKey: Uint8Array;
  chains?: readonly string[];
  features?: readonly string[];
}

interface StandardWallet {
  name: string;
  chains?: readonly string[];
  accounts: readonly StandardWalletAccount[];
  features: Record<string, unknown>;
}

interface WindowWithSolana extends Window {
  phantom?: { solana?: DetectedSolanaProvider & { isPhantom?: boolean } };
  solflare?: DetectedSolanaProvider & { isSolflare?: boolean };
  solana?: DetectedSolanaProvider & { isPhantom?: boolean; isSolflare?: boolean };
}

export interface WalletContextValue {
  availableWallets: Array<{ id: string; name: string }>;
  connected: boolean;
  connecting: boolean;
  walletName: string | null;
  publicKey: string | null;
  error: string | null;
  connect: (preferredId?: string) => Promise<void>;
  disconnect: () => Promise<void>;
  signAndSendDevnetBase64Tx: (txBase64: string) => Promise<{
    signature: string;
    explorerUrl: string;
  }>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function uint8ArrayToBase58(bytes: Uint8Array): string {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  if (bytes.length === 0) return "";
  const digits: number[] = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i]!;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j]! << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros++;
  }
  let res = "1".repeat(leadingZeros);
  for (let i = digits.length - 1; i >= 0; i--) {
    res += ALPHABET[digits[i]!]!;
  }
  return res;
}

function detectInjectedProviders(): Array<{
  id: string;
  name: string;
  kind: "injected";
  provider: DetectedSolanaProvider;
}> {
  if (typeof window === "undefined") return [];
  const w = window as WindowWithSolana;
  const found: Array<{
    id: string;
    name: string;
    kind: "injected";
    provider: DetectedSolanaProvider;
  }> = [];

  const phantom = w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined);
  if (phantom && typeof phantom.connect === "function") {
    found.push({ id: "phantom", name: "Phantom", kind: "injected", provider: phantom });
  }
  const solflare = w.solflare ?? (w.solana?.isSolflare ? w.solana : undefined);
  if (solflare && typeof solflare.connect === "function") {
    found.push({ id: "solflare", name: "Solflare", kind: "injected", provider: solflare });
  }
  if (found.length === 0 && w.solana && typeof w.solana.connect === "function") {
    found.push({ id: "solana", name: "Solana Wallet", kind: "injected", provider: w.solana });
  }
  return found;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [standardWallets, setStandardWallets] = useState<StandardWallet[]>([]);
  const [availableWallets, setAvailableWallets] = useState<Array<{ id: string; name: string }>>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Wallet Standard discovery (`wallet-standard:app-ready`) + injected Phantom/Solflare detection
  useEffect(() => {
    if (typeof window === "undefined") return;
    const discovered: StandardWallet[] = [];

    const register = (...wallets: StandardWallet[]) => {
      let changed = false;
      for (const wallet of wallets) {
        const isSolana =
          wallet?.chains?.some((c) => c.startsWith("solana:")) ||
          Boolean(wallet?.features?.["solana:signAndSendTransaction"]);
        if (isSolana && !discovered.some((d) => d.name === wallet.name)) {
          discovered.push(wallet);
          changed = true;
        }
      }
      if (changed) {
        setStandardWallets([...discovered]);
      }
    };

    const onRegister = (event: Event) => {
      const custom = event as CustomEvent<((api: { register: typeof register }) => void) | undefined>;
      if (typeof custom.detail === "function") {
        custom.detail({ register });
      }
    };

    try {
      window.addEventListener("wallet-standard:register-wallet", onRegister);
      window.dispatchEvent(
        new CustomEvent("wallet-standard:app-ready", { detail: { register } })
      );
    } catch {
      // Safe no-op in headless/restricted browsers
    }

    const syncList = () => {
      const injected = detectInjectedProviders().map((p) => ({ id: p.id, name: p.name }));
      const std = discovered
        .filter((s) => !injected.some((i) => i.name.toLowerCase() === s.name.toLowerCase()))
        .map((s) => ({ id: `std:${s.name}`, name: s.name }));
      setAvailableWallets([...injected, ...std]);
    };

    syncList();
    const timer = window.setTimeout(syncList, 350);
    return () => {
      window.clearTimeout(timer);
      try {
        window.removeEventListener("wallet-standard:register-wallet", onRegister);
      } catch {
        // Safe no-op in headless/restricted browsers
      }
    };
  }, []);

  useEffect(() => {
    const injected = detectInjectedProviders().map((p) => ({ id: p.id, name: p.name }));
    const std = standardWallets
      .filter((s) => !injected.some((i) => i.name.toLowerCase() === s.name.toLowerCase()))
      .map((s) => ({ id: `std:${s.name}`, name: s.name }));
    setAvailableWallets([...injected, ...std]);
  }, [standardWallets]);

  const connect = useCallback(
    async (preferredId?: string) => {
      setError(null);
      setConnecting(true);
      try {
        const injected = detectInjectedProviders();
        const chosenStd = preferredId?.startsWith("std:")
          ? standardWallets.find((w) => `std:${w.name}` === preferredId)
          : injected.length === 0
            ? standardWallets[0]
            : undefined;

        if (chosenStd) {
          const feat = chosenStd.features["standard:connect"] as
            | { connect: () => Promise<{ accounts: readonly StandardWalletAccount[] }> }
            | undefined;
          if (!feat || typeof feat.connect !== "function") {
            throw new Error(`${chosenStd.name} does not expose standard:connect.`);
          }
          const res = await feat.connect();
          const acct = res.accounts[0] ?? chosenStd.accounts[0];
          if (!acct?.address) throw new Error("No Solana account returned by wallet.");
          setActiveId(`std:${chosenStd.name}`);
          setWalletName(chosenStd.name);
          setPublicKey(acct.address);
          return;
        }

        const chosenInj = preferredId
          ? injected.find((p) => p.id === preferredId) ?? injected[0]
          : injected[0];

        if (!chosenInj) {
          setError(
            "No Solana wallet extension detected (Phantom / Solflare). Terminal stays 100% usable in read-only mode with unsigned Devnet Blink memo previews."
          );
          return;
        }

        const res = await chosenInj.provider.connect();
        const pkObj = res?.publicKey ?? chosenInj.provider.publicKey;
        const addr =
          typeof pkObj?.toBase58 === "function"
            ? pkObj.toBase58()
            : typeof pkObj?.toString === "function"
              ? pkObj.toString()
              : null;
        if (!addr) throw new Error("Wallet connected without returning a public key.");
        setActiveId(chosenInj.id);
        setWalletName(chosenInj.name);
        setPublicKey(addr);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Wallet connection rejected.");
      } finally {
        setConnecting(false);
      }
    },
    [standardWallets]
  );

  const disconnect = useCallback(async () => {
    setError(null);
    try {
      if (activeId?.startsWith("std:")) {
        const w = standardWallets.find((s) => `std:${s.name}` === activeId);
        const feat = w?.features["standard:disconnect"] as
          | { disconnect: () => Promise<void> }
          | undefined;
        await feat?.disconnect?.();
      } else if (activeId) {
        const inj = detectInjectedProviders().find((p) => p.id === activeId);
        await inj?.provider.disconnect?.();
      }
    } catch {
      // Ignore disconnect errors cleanly
    } finally {
      setActiveId(null);
      setWalletName(null);
      setPublicKey(null);
    }
  }, [activeId, standardWallets]);

  const signAndSendDevnetBase64Tx = useCallback(
    async (txBase64: string): Promise<{ signature: string; explorerUrl: string }> => {
      if (!publicKey || !activeId) {
        throw new Error("Connect a Solana wallet (Phantom or Solflare) set to Devnet first.");
      }
      const txBytes = base64ToUint8Array(txBase64);

      // Prefer Wallet Standard `solana:signAndSendTransaction` pinned strictly to `solana:devnet`
      const matchingStd = standardWallets.find(
        (s) =>
          `std:${s.name}` === activeId ||
          (walletName && s.name.toLowerCase() === walletName.toLowerCase())
      );
      const stdFeat = matchingStd?.features["solana:signAndSendTransaction"] as
        | {
            signAndSendTransaction: (
              ...inputs: Array<{
                account: StandardWalletAccount;
                transaction: Uint8Array;
                chain: "solana:devnet";
              }>
            ) => Promise<Array<{ signature: Uint8Array }>>;
          }
        | undefined;
      const stdAccount = matchingStd?.accounts.find((a) => a.address === publicKey) ?? matchingStd?.accounts[0];

      if (stdFeat && stdAccount && typeof stdFeat.signAndSendTransaction === "function") {
        const results = await stdFeat.signAndSendTransaction({
          account: stdAccount,
          transaction: txBytes,
          chain: "solana:devnet"
        });
        const sigBytes = results[0]?.signature;
        if (!sigBytes) throw new Error("Wallet returned empty signature.");
        const sig = uint8ArrayToBase58(sigBytes);
        return {
          signature: sig,
          explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=devnet`
        };
      }

      // Fallback guidance when only legacy injected provider exists without Wallet Standard bytes input
      throw new Error(
        "Connected wallet does not expose Wallet Standard solana:signAndSendTransaction for raw wire bytes. Switch Phantom/Solflare to latest version or copy the unsigned base64 TX below."
      );
    },
    [activeId, publicKey, standardWallets, walletName]
  );

  return (
    <WalletContext.Provider
      value={{
        availableWallets,
        connected: Boolean(publicKey),
        connecting,
        walletName,
        publicKey,
        error,
        connect,
        disconnect,
        signAndSendDevnetBase64Tx
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
