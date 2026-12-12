# あなたを学ぶAI（Android アプリ版）

今の Web アプリの画面を WebView で表示し、AI は端末の中で動く llama.cpp（llama-server）に任せるアプリです。
GitHub Actions（.github/workflows/android.yml）が組み立てて、Releases に `manabu-ai.apk` を置きます。

- AI本体（GGUF）は初回にアプリが Hugging Face からダウンロードします。
- llama-server は 127.0.0.1 だけで待ち受け、外からは届きません。
- 返事作りはフォアグラウンドサービスで動くので、画面を閉じても続きます。
