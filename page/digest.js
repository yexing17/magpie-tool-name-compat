(() => {
  const constants = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]

  function rotate(value, bits) {
    return (value >>> bits) | (value << (32 - bits))
  }

  function utf8(text) {
    const bytes = []
    for (const character of text) {
      let code = character.codePointAt(0)
      if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd
      if (code < 128) bytes.push(code)
      else if (code < 2048) bytes.push(192 | code >> 6, 128 | code & 63)
      else if (code < 65536) bytes.push(224 | code >> 12, 128 | code >> 6 & 63, 128 | code & 63)
      else bytes.push(240 | code >> 18, 128 | code >> 12 & 63, 128 | code >> 6 & 63, 128 | code & 63)
    }
    return bytes
  }

  globalThis.nameCompatDigest = function sha256(text) {
    const data = utf8(text)
    const bits = data.length * 8
    data.push(128)
    while (data.length % 64 !== 56) data.push(0)
    for (let shift = 56; shift >= 0; shift -= 8) data.push(Math.floor(bits / (2 ** shift)) & 255)

    const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
    const words = new Array(64)
    for (let offset = 0; offset < data.length; offset += 64) {
      for (let index = 0; index < 16; index++) {
        const pos = offset + index * 4
        words[index] = data[pos] << 24 | data[pos + 1] << 16 | data[pos + 2] << 8 | data[pos + 3]
      }
      for (let index = 16; index < 64; index++) {
        const left = words[index - 15]
        const right = words[index - 2]
        const low = rotate(left, 7) ^ rotate(left, 18) ^ (left >>> 3)
        const high = rotate(right, 17) ^ rotate(right, 19) ^ (right >>> 10)
        words[index] = (words[index - 16] + low + words[index - 7] + high) | 0
      }
      let [first, second, third, fourth, fifth, sixth, seventh, eighth] = hash
      for (let index = 0; index < 64; index++) {
        const choose = (fifth & sixth) ^ (~fifth & seventh)
        const majority = (first & second) ^ (first & third) ^ (second & third)
        const high = rotate(fifth, 6) ^ rotate(fifth, 11) ^ rotate(fifth, 25)
        const low = rotate(first, 2) ^ rotate(first, 13) ^ rotate(first, 22)
        const sum = eighth + high + choose + constants[index] + words[index]
        eighth = seventh
        seventh = sixth
        sixth = fifth
        fifth = (fourth + sum) | 0
        fourth = third
        third = second
        second = first
        first = (sum + low + majority) | 0
      }
      const block = [first, second, third, fourth, fifth, sixth, seventh, eighth]
      for (let index = 0; index < 8; index++) hash[index] = (hash[index] + block[index]) >>> 0
    }
    return hash.map(word => word.toString(16).padStart(8, "0")).join("")
  }
})()
