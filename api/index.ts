import express from "express";
import { GoogleGenAI } from "@google/genai";

interface Connection {
  id: string;
  ip: string;
  port: number;
  protocol: string;
  status: "Allowed" | "Blocked" | "Monitored";
  threatLevel: "Low" | "Medium" | "High" | "Critical";
  country: string;
  city: string;
  lat: number;
  lng: number;
  timestamp: number;
  targetService: string;
  threatDetails?: string;
}

const connections: Connection[] = [];
let lastAgentPing: number | null = null;
let ai: GoogleGenAI | null = null;

function getGenAI() {
  if (!ai) {
    if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY missing");
    ai = new GoogleGenAI({});
  }
  return ai;
}

// Helper to generate IDs
const generateId = () => Math.random().toString(36).substr(2, 9);

const app = express();

app.use(express.json());

// API Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/agent-status", (req, res) => {
  res.json({ 
    lastPing: lastAgentPing,
    isActive: lastAgentPing ? (Date.now() - lastAgentPing < 30000) : false,
    connectionCount: connections.length
  });
});

app.get("/api/connections", (req, res) => {
  res.json(connections.slice(0, 500)); // Return last 500
});

app.post("/api/connections", (req, res) => {
  const data = req.body;
  lastAgentPing = Date.now();
  
  if (data.ip) {
    connections.unshift({
      ...data,
      id: generateId(),
      timestamp: Date.now(),
      threatLevel: data.threatLevel || "Low",
      status: data.status || "Monitored",
      country: data.country || "Unknown",
      city: data.city || "Unknown",
      lat: data.lat || 0,
      lng: data.lng || 0,
      targetService: data.targetService || "External"
    });
    // keep memory in check
    if (connections.length > 2000) connections.length = 2000;
  }
  
  res.json({ success: true, message: "Logged", timestamp: lastAgentPing });
});

app.delete("/api/connections", (req, res) => {
  connections.length = 0;
  lastAgentPing = null;
  res.json({ success: true, message: "Logs cleared" });
});

app.post("/api/ai/analyze", async (req, res) => {
  try {
    const genai = getGenAI();
    // take the top N highest threat level connections if there are a lot, or just the top 50
    const relevantConnections = connections
      .filter(c => c.threatLevel === "High" || c.threatLevel === "Critical" || c.threatLevel === "Medium")
      .slice(0, 50);
      
    // if not enough threats, just use whatever we have recent
    const dataToAnalyze = relevantConnections.length > 0 ? relevantConnections : connections.slice(0, 20);

    const prompt = `You are an elite Network Security Analyst AI (Callsign: OVERWATCH).
    
Examine the following recent connection logs from the server network.
Format your response in Markdown. Use an authoritative, analytical SOC (Security Operations Center) tone.

Analyze the traffic and provide:
1. **Executive Summary**: A brief 2-3 sentence overview of the current threat landscape.
2. **Key Anomalies**: Bullet points highlighting specific concerning IP addresses, ports, or protocols (if any are present).
3. **Recommended Actions**: 2-3 immediate, actionable operational security tips to mitigate anything suspicious you see.

Logs:
${JSON.stringify(dataToAnalyze, null, 2)}`;

    const response = await genai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
    });

    res.json({ analysis: response.text });
  } catch (error: any) {
    console.error("AI Analysis Error:", error);
    res.status(500).json({ error: error.message || "Failed to analyze threats" });
  }
});

export default app;
