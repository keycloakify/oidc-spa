import path from "node:path";
import webpack from "webpack";
import CopyPlugin from "copy-webpack-plugin";
import HtmlWebpackPlugin from "html-webpack-plugin";
import MiniCssExtractPlugin from "mini-css-extract-plugin";

// Path the app is hosted under, e.g. "/" or "/dashboard/".
const BASE_URL = "/";

/** @type {import("webpack").Configuration & import("webpack-dev-server").WebpackConfiguration} */
export default {
    // oidc-spa initializes here, then loads src/main.tsx.
    entry: "./src/main.earlyInit.ts",
    output: {
        path: path.resolve(import.meta.dirname, "dist/client"),
        publicPath: BASE_URL,
        // Keep this naming: oidc-spa's token substitution relies on it to recognize the
        // app's own scripts and block attempts to download them with fetch() or XHR.
        filename: "assets/[name]-[contenthash:8].js",
        chunkFilename: "assets/[name]-[contenthash:8].js",
        assetModuleFilename: "assets/[name]-[contenthash:8][ext]",
        clean: true
    },
    resolve: {
        extensions: [".tsx", ".ts", ".js"],
        alias: { "~": path.resolve(import.meta.dirname, "src") }
    },
    module: {
        rules: [
            {
                test: /\.tsx?$/,
                exclude: /node_modules/,
                loader: "swc-loader",
                options: {
                    jsc: {
                        parser: { syntax: "typescript", tsx: true },
                        transform: { react: { runtime: "automatic" } },
                        target: "es2022"
                    }
                }
            },
            { test: /\.css$/, use: [MiniCssExtractPlugin.loader, "css-loader"] },
            { test: /\.svg$/, type: "asset/resource" }
        ]
    },
    // Only the PUBLIC_* variables of .env can be read from the frontend code.
    dotenv: { prefix: "PUBLIC_" },
    plugins: [
        new webpack.DefinePlugin({ "process.env.BASE_URL": JSON.stringify(BASE_URL) }),
        new HtmlWebpackPlugin({ template: "index.html" }),
        new MiniCssExtractPlugin({ filename: "assets/[name]-[contenthash:8].css" }),
        new CopyPlugin({ patterns: ["public"] })
    ],
    devServer: {
        host: "app.localhost",
        port: 3000,
        historyApiFallback: true,
        proxy: [
            {
                context: ["/api"],
                target: "http://127.0.0.1:3001",
                // Preserve the browser-facing host for DPoP proof validation.
                changeOrigin: false
            }
        ]
    }
};
