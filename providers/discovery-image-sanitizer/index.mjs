import jpeg from "@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm";
import png from "@jsquash/png/codec/pkg/squoosh_png_bg.wasm";
import webp from "@jsquash/webp/codec/dec/webp_dec.wasm";
import encoder from "@jsquash/webp/codec/enc/webp_enc.wasm";
import {loadWasmCodecs} from "./codecs.mjs";
import {createSanitizer} from "./service.mjs";

const codecs=loadWasmCodecs({jpeg,png,webp,encoder});
const sanitize=createSanitizer(()=>codecs);
export default {fetch:sanitize};
