// Turns codes such as :ramen: into emoji. The codes are the ones Slack uses.
import codes from 'emojibase-data/en/shortcodes/iamcal.json'
import {isEmoji} from './dates.js'
// Handy words that Slack has no code for.
const aliases={haha:'laughing',lol:'joy',onsen:'hotsprings',sakura:'cherry_blossom'}
// The data leaves out the character that asks for a color emoji, such as in ♨️.
const colorful=s=>s.replace(/(?!\p{Emoji_Presentation}|\p{Emoji_Modifier})\p{Extended_Pictographic}(?!\uFE0F|\p{Emoji_Modifier})/gu,'$&\uFE0F')
const names=new Map()
for(const [hex,list] of Object.entries(codes)){
 const char=colorful(String.fromCodePoint(...hex.split('-').map(x=>parseInt(x,16))))
 // Skip the bare skin tones.
 if(isEmoji(char))for(const name of [].concat(list))if(!names.has(name))names.set(name,char)
}
const named=name=>names.get(name)||names.get(aliases[name])||''
// While typing, only a closing colon finishes a code.
export function finishCode(text){
 const code=/^:([^:\s]+):$/.exec(text.trim())
 return code?named(code[1].toLowerCase()):''
}
// When saving, the colons are optional.
export function readEmoji(text){
 const s=text.trim()
 return isEmoji(s)?s:named(s.toLowerCase().replace(/^:|:$/g,''))
}
