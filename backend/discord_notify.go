package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	defaultDiscordWebhookFile = "discord_webhook.txt"
	discordMaxContent         = 2000
)

func discordWebhookFile() string {
	if p := os.Getenv("DISCORD_WEBHOOK_FILE"); p != "" {
		return p
	}
	return defaultDiscordWebhookFile
}

var (
	discordOnce    sync.Once
	discordURL     string
	discordLoadErr error
)

func discordWebhookURL() (string, error) {
	discordOnce.Do(func() {
		data, err := os.ReadFile(discordWebhookFile())
		if err != nil {
			discordLoadErr = fmt.Errorf("read %s: %w", discordWebhookFile(), err)
			return
		}
		url := strings.TrimSpace(string(data))
		if url == "" {
			discordLoadErr = fmt.Errorf("%s is empty", discordWebhookFile())
			return
		}
		if !strings.HasPrefix(url, "https://discord.com/") &&
			!strings.HasPrefix(url, "https://discordapp.com/") {
			discordLoadErr = fmt.Errorf("webhook URL doesn't look like a Discord webhook: %q", url)
			return
		}
		discordURL = url
	})
	return discordURL, discordLoadErr
}

func postDiscordAs(username, content string) error {
	url, err := discordWebhookURL()
	if err != nil {
		return err
	}
	// allowed_mentions is empty on purpose: message bodies carry player-chosen
	// names, and without this a player calling themselves "@everyone" would
	// ping the channel.
	body, _ := json.Marshal(map[string]any{
		"content":          content,
		"username":         username,
		"allowed_mentions": map[string]any{"parse": []string{}},
	})
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return fmt.Errorf("discord webhook %d: %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}
	return nil
}
