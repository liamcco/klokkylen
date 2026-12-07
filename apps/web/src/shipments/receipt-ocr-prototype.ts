import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import swedishDataPath from "@tesseract.js-data/swe/4.0.0_best_int/swe.traineddata.gz?url";

export async function readReceiptPhoto(file: File) {
  const langPath = new URL("./", new URL(swedishDataPath, window.location.href)).href;
  const worker = await new Promise<Worker>((resolve, reject) => {
    createWorker("swe", OEM.LSTM_ONLY, {
      workerPath,
      corePath,
      langPath,
      workerBlobURL: false,
      cacheMethod: "none",
      errorHandler: reject,
    }).then(resolve, reject);
  });

  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const { data } = await worker.recognize(file);
    return data.text.trim();
  } finally {
    await worker.terminate();
  }
}
