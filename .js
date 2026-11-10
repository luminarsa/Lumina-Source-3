
const url = "https://s.torrentio.to/v1/sources/stream?type=movie&id=936075";

const headers = {
    "Accept": "text/event-stream",
    "Accept-Language": "en-US,en;q=0.9",
    "Origin": "https://stream.vidplay.to",
    "Referer": "https://stream.vidplay.to/",
    "Priority": "u=1, i",
    "Sec-CH-UA": '"Not-A.Brand";v="99", "Microsoft Edge";v="157", "Chromium";v="157"',
    "Sec-CH-UA-Mobile": "?0",
    "Sec-CH-UA-Platform": '"Windows"',
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "cross-site",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0"
};

async function main() {
    try {
        const response = await fetch(url, {
            method: "GET",
            headers
        });

        console.log("Status:", response.status);
        console.log("Content-Type:", response.headers.get("content-type"));
        console.log("\n--- RESPONSE ---\n");

        if (!response.ok) {
            console.log(await response.text());
            return;
        }

        if (!response.body) {
            console.log("Empty response body.");
            return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        while (true) {
            const { value, done } = await reader.read();

            if (done) break;

            process.stdout.write(decoder.decode(value, { stream: true }));
        }

        process.stdout.write(decoder.decode());

    } catch (error) {
        console.error("Request failed:", error.message);
    }
}

main();
