const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const webpack = require('webpack');

module.exports = {
  target: 'web', // Keeps the 'require' fix
  mode: 'development', // Explicitly set mode
  
  entry: './src/index.js',
  
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.js',
    publicPath: '/', // Forces absolute paths for assets
    clean: true, // Cleans dist folder before build
  },
  
  module: {
    rules: [
      {
        test: /\.(js|jsx)$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: ['@babel/preset-env', '@babel/preset-react'],
          },
        },
      },
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader'],
      },
    ],
  },
  
  resolve: {
    extensions: ['.js', '.jsx'],
    fallback: {
      "stream": require.resolve("stream-browserify"),
      "events": require.resolve("events/"),
      "path": require.resolve("path-browserify"),
      "fs": false,
      "crypto": false,
    },
  },
  
  plugins: [
    new HtmlWebpackPlugin({
      template: './public/index.html',
      filename: 'index.html', // Explicitly name it
    }),
    new webpack.ProvidePlugin({
      process: 'process/browser',
      Buffer: ['buffer', 'Buffer'],
    }),
  ],
  
  devServer: {
    // 💡 FIX: Serve static files from 'public' if webpack fails
    static: {
      directory: path.join(__dirname, 'public'), 
    },
    port: 8080,
    hot: true,
    // 💡 FIX: Force all 404s to go to index.html
    historyApiFallback: {
      index: '/index.html'
    },
  },
  
  optimization: {
    minimize: false,
  },
};