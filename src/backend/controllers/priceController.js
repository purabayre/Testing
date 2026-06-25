const mongoose = require("mongoose");
const BottlePrice = require("../models/BottlePrice");
const memoryStore = require("../services/memoryStore");

const DEFAULT_PRICE = 5.0;

const isUsingMemoryStore = () => !memoryStore.isDbConnected(mongoose);

const formatPriceResponse = (price) => ({
  price: price.price,
  effective_from: price.effective_from,
  status: price.status,
});

const cleanPriceObject = (price) => {
  const { _id, createdAt, updatedAt, __v, ...clean } = price.toObject();

  return clean;
};

// SET PRICE
exports.setPrice = async (req, res) => {
  let session;

  try {
    let { price } = req.body;

    price = Number(price);

    if (!price || isNaN(price) || price <= 0) {
      return res.status(400).json({
        message: "Price must be a valid number",
      });
    }

    if (isUsingMemoryStore()) {
      const saved = memoryStore.setPrice(price);

      return res.status(201).json({
        updatedPrice: formatPriceResponse(saved),
      });
    }

    session = await mongoose.startSession();
    session.startTransaction();

    await BottlePrice.updateMany(
      { status: "ACTIVE" },
      { status: "ARCHIVED" },
      { session },
    );

    const saved = await new BottlePrice({
      price,
      effective_from: new Date(),
      status: "ACTIVE",
    }).save({ session });

    await session.commitTransaction();
    session.endSession();

    return res.status(201).json({
      updatedPrice: formatPriceResponse(saved),
    });
  } catch (err) {
    if (session) {
      await session.abortTransaction();
      session.endSession();
    }

    console.log(err);
    return res.status(500).send("server error");
  }
};

// GET CURRENT PRICE
exports.getCurrentPrice = async (req, res) => {
  try {
    if (isUsingMemoryStore()) {
      const currentPrice = memoryStore.getActivePrice();

      return res.json({
        currentPrice,
        message:
          currentPrice.status === "DEFAULT"
            ? "Default price is being used because no price is set yet."
            : undefined,
      });
    }

    let price = await BottlePrice.findOne({
      status: "ACTIVE",
    }).sort({
      effective_from: -1,
    });

    if (!price) {
      price = await BottlePrice.findOne().sort({
        effective_from: -1,
      });
    }

    if (!price) {
      return res.json({
        currentPrice: {
          price: DEFAULT_PRICE,
          effective_from: null,
          status: "DEFAULT",
        },
        message: "Default price is being used because no price is set yet.",
      });
    }

    const cleanPrice = cleanPriceObject(price);

    return res.json({
      currentPrice: formatPriceResponse(cleanPrice),
    });
  } catch (err) {
    return res.status(500).send("server error");
  }
};

// GET PRICE HISTORY
exports.getPriceHistory = async (req, res) => {
  try {
    if (isUsingMemoryStore()) {
      return res.json(memoryStore.getPriceHistory());
    }

    const DEFAULT_PRICE = 5;

    const prices = await BottlePrice.find().sort({ effective_from: -1 });

    const defaultPriceRow = {
      price: DEFAULT_PRICE,
      effective_from: null,
      status: "DEFAULT",
      message: "System default price",
    };

    if (prices.length === 0) {
      return res.json([defaultPriceRow]);
    }

    const result = [
      ...prices.map((price) => {
        const clean = cleanPriceObject(price);

        return {
          ...clean,
          status: clean.status ?? "ARCHIVED",
        };
      }),
      defaultPriceRow,
    ];

    return res.json(result);
  } catch (err) {
    console.log(err);
    return res.status(500).send("server error");
  }
};
