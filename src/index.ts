import "dotenv/config";
import app from "./app.js";

const PORT = Number(process.env.PORT) || 8500;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

export default app;
