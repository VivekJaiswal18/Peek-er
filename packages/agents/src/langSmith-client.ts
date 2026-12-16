import 'dotenv/config'
import {Client} from "langsmith"

export const langsmithClient = new Client({
    apiKey: process.env.LANGSMITH_API_KEY!,
});