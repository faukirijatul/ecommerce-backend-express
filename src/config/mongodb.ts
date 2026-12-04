import mongoose from "mongoose";

const connectDb = async (): Promise<void> => {
  try {
    await mongoose.connect(process.env.DATABASE_URI as string);
    console.log("Database connected");
  } catch (error) {
    console.log(error);
  }
};

export default connectDb;
