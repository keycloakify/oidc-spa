import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";

export function installWebCryptoFallback(): boolean {
    const { crypto } = window;

    if (crypto.subtle !== undefined) {
        return false;
    }

    // Implements only the WebCrypto operations used by oidc-spa and oidc-client-ts.
    // Keep private key material outside the exposed CryptoKey-shaped objects.
    const keyData = new WeakMap<CryptoKey, { publicKey: Uint8Array; secretKey?: Uint8Array }>();

    const createKey = (params: {
        type: "public" | "private";
        extractable: boolean;
        usages: KeyUsage[];
        publicKey: Uint8Array;
        secretKey?: Uint8Array;
    }): CryptoKey => {
        const { type, extractable, usages, publicKey, secretKey } = params;
        const key: CryptoKey = {
            type,
            extractable,
            algorithm: { name: "ECDSA", namedCurve: "P-256" } as EcKeyAlgorithm,
            usages
        };

        Object.freeze(key.algorithm);
        Object.freeze(key.usages);
        Object.freeze(key);
        keyData.set(key, { publicKey, secretKey });

        return key;
    };

    const subtle = {
        async digest(algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> {
            requireAlgorithm(algorithm, "SHA-256");
            return new Uint8Array(sha256(toBytes(data))).buffer;
        },
        async generateKey(
            algorithm: EcKeyGenParams,
            extractable: boolean,
            keyUsages: KeyUsage[]
        ): Promise<CryptoKeyPair> {
            requireAlgorithm(algorithm, "ECDSA");

            if (algorithm.namedCurve !== "P-256") {
                throw new DOMException("Only the P-256 curve is supported", "NotSupportedError");
            }

            if (
                !keyUsages.includes("sign") ||
                keyUsages.some(usage => usage !== "sign" && usage !== "verify")
            ) {
                throw new DOMException("Invalid ECDSA key usages", "SyntaxError");
            }

            const secretKey = p256.utils.randomSecretKey();
            const publicKey = p256.getPublicKey(secretKey, false);

            return {
                privateKey: createKey({
                    type: "private",
                    extractable,
                    usages: ["sign"],
                    publicKey,
                    secretKey
                }),
                publicKey: createKey({
                    type: "public",
                    extractable: true,
                    usages: keyUsages.includes("verify") ? ["verify"] : [],
                    publicKey
                })
            };
        },
        async exportKey(format: KeyFormat, key: CryptoKey): Promise<JsonWebKey> {
            if (format !== "jwk") {
                throw new DOMException("Only JWK export is supported", "NotSupportedError");
            }

            const data = keyData.get(key);

            if (data === undefined || !key.extractable) {
                throw new DOMException("The key cannot be exported", "InvalidAccessError");
            }

            return {
                kty: "EC",
                crv: "P-256",
                x: toBase64Url(data.publicKey.subarray(1, 33)),
                y: toBase64Url(data.publicKey.subarray(33, 65)),
                ...(data.secretKey === undefined ? {} : { d: toBase64Url(data.secretKey) }),
                ext: key.extractable,
                key_ops: [...key.usages]
            };
        },
        async sign(algorithm: EcdsaParams, key: CryptoKey, data: BufferSource): Promise<ArrayBuffer> {
            requireAlgorithm(algorithm, "ECDSA");
            requireAlgorithm(algorithm.hash, "SHA-256");

            const material = keyData.get(key);

            if (material?.secretKey === undefined || !key.usages.includes("sign")) {
                throw new DOMException("The key cannot be used for signing", "InvalidAccessError");
            }

            // WebCrypto and JWS both use the compact 64-byte r || s encoding for ES256.
            return new Uint8Array(
                p256.sign(toBytes(data), material.secretKey, { prehash: true, format: "compact" })
            ).buffer;
        }
    };

    Object.defineProperty(crypto, "subtle", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: subtle
    });

    if (crypto.randomUUID === undefined) {
        const randomUUID: Crypto["randomUUID"] = () => {
            const bytes = crypto.getRandomValues(new Uint8Array(16));
            bytes[6] = (bytes[6] & 0x0f) | 0x40;
            bytes[8] = (bytes[8] & 0x3f) | 0x80;
            const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

            return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
                16,
                20
            )}-${hex.slice(20)}`;
        };

        Object.defineProperty(crypto, "randomUUID", {
            configurable: true,
            enumerable: true,
            writable: true,
            value: randomUUID
        });
    }

    return true;
}

function requireAlgorithm(algorithm: AlgorithmIdentifier, expectedName: string): void {
    const name = typeof algorithm === "string" ? algorithm : algorithm.name;

    if (name.toUpperCase() !== expectedName) {
        throw new DOMException(`Only ${expectedName} is supported`, "NotSupportedError");
    }
}

function toBytes(data: BufferSource): Uint8Array {
    return ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(data);
}

function toBase64Url(bytes: Uint8Array): string {
    return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
}
