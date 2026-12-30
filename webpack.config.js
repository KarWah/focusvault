const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const HtmlWebpackPlugin = require('html-webpack-plugin');

const PUBLIC_DIR = path.resolve(__dirname, 'public');
// Files from public/ copied verbatim into dist/ (index.html is handled by HtmlWebpackPlugin,
// sw.js is templated by ServiceWorkerPlugin below).
const STATIC_FILES = ['manifest.webmanifest', 'icons'];

function listFiles(rel) {
  const abs = path.join(PUBLIC_DIR, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isDirectory()) {
    return fs.readdirSync(abs).flatMap((name) => listFiles(path.join(rel, name)));
  }
  return [rel];
}

/**
 * Tiny replacement for copy-webpack-plugin + workbox:
 *  - copies public/ static files (manifest, icons) into the output,
 *  - emits sw.js with the precache list (index + hashed bundles + icons) and a cache version
 *    derived from the build hash, so every build invalidates the old shell cache.
 */
class StaticAndServiceWorkerPlugin {
  apply(compiler) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.thisCompilation.tap('StaticAndServiceWorkerPlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        { name: 'StaticAndServiceWorkerPlugin', stage: Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE },
        () => {
          for (const rel of STATIC_FILES.flatMap(listFiles)) {
            const abs = path.join(PUBLIC_DIR, rel);
            compilation.fileDependencies.add(abs);
            const name = rel.split(path.sep).join('/');
            if (!compilation.getAsset(name)) {
              compilation.emitAsset(name, new sources.RawSource(fs.readFileSync(abs)));
            }
          }

          const swSrc = path.join(PUBLIC_DIR, 'sw.js');
          if (!fs.existsSync(swSrc)) return;
          compilation.fileDependencies.add(swSrc);

          const assets = Object.keys(compilation.assets)
            .filter((n) => !n.endsWith('.map') && !n.endsWith('.LICENSE.txt') && n !== 'index.html' && n !== 'sw.js' && !n.endsWith('tray.png'))
            .filter((n) => /\.(js|css|png|svg|webmanifest)$/.test(n))
            .sort();
          const precache = ['/', ...assets.map((n) => '/' + n)];
          const version = crypto.createHash('sha256').update(precache.join('\n') + compilation.hash).digest('hex').slice(0, 12);
          const sw = fs.readFileSync(swSrc, 'utf8')
            .replace('__CACHE_VERSION__', version)
            .replace('__PRECACHE_MANIFEST__', JSON.stringify(precache));
          compilation.emitAsset('sw.js', new sources.RawSource(sw));
        }
      );
    });
  }
}

module.exports = (_env = {}, argv = {}) => {
  const mode = argv.mode || process.env.NODE_ENV || 'production';
  const isProd = mode === 'production';

  return {
    target: 'web',
    mode,
    entry: './src/index.js',

    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: isProd ? 'js/[name].[contenthash:10].js' : 'js/[name].js',
      chunkFilename: isProd ? 'js/[name].[contenthash:10].js' : 'js/[name].js',
      assetModuleFilename: 'assets/[name].[contenthash:10][ext]',
      publicPath: '/',
      clean: true,
    },

    devtool: isProd ? false : 'eval-cheap-module-source-map',

    module: {
      rules: [
        {
          test: /\.(js|jsx)$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              cacheDirectory: true,
              presets: [
                ['@babel/preset-env', { targets: 'defaults and supports es6-module' }],
                ['@babel/preset-react', { runtime: 'automatic' }],
              ],
            },
          },
        },
        {
          test: /\.css$/,
          use: ['style-loader', 'css-loader'],
        },
        {
          test: /\.(png|jpe?g|gif|svg|webp|woff2?)$/i,
          type: 'asset',
        },
      ],
    },

    resolve: {
      extensions: ['.js', '.jsx'],
    },

    plugins: [
      new HtmlWebpackPlugin({
        template: './public/index.html',
        filename: 'index.html',
        minify: isProd,
      }),
      new StaticAndServiceWorkerPlugin(),
    ],

    optimization: {
      minimize: isProd,
      splitChunks: isProd ? { chunks: 'all', cacheGroups: { vendor: { test: /[\\/]node_modules[\\/]/, name: 'vendor', chunks: 'initial' } } } : false,
    },

    performance: { hints: false },

    devServer: {
      port: 8080,
      host: '127.0.0.1',
      hot: true,
      static: false,
      historyApiFallback: true,
      proxy: [
        {
          context: ['/api'],
          target: 'http://127.0.0.1:3000',
          changeOrigin: false,
        },
      ],
    },
  };
};
