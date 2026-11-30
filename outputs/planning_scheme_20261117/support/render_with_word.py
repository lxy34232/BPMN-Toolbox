"""Use native Word PDF export, then the packaged render_docx PNG pipeline on Windows."""
from pathlib import Path
import importlib.util
import os
import shutil
import sys
import tempfile

SKILL=Path(r'C:/Users/lxy34/.codex/plugins/cache/openai-primary-runtime/documents/26.1112.11217/skills/documents')
HERE=Path(__file__).resolve().parent
tmp=HERE/'renderer_tmp'
tmp.mkdir(exist_ok=True)
os.environ['TEMP']=str(tmp)
os.environ['TMP']=str(tmp)
tempfile.tempdir=str(tmp)
poppler=Path(r'C:/Users/lxy34/.cache/codex-runtimes/codex-primary-runtime/dependencies/native/poppler/Library/bin')
os.environ['PATH']=str(poppler)+os.pathsep+str(Path(sys.executable).parent)+os.pathsep+os.environ.get('PATH','')
input_path,pdf_path,output_dir=map(lambda s:Path(s).resolve(),sys.argv[1:4])
spec=importlib.util.spec_from_file_location('render_docx',SKILL/'render_docx.py')
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
def word_pdf_adapter(input_arg,user_profile,convert_tmp_dir,stem,verbose=False):
    dest=Path(convert_tmp_dir)/(stem+'.pdf')
    shutil.copyfile(pdf_path,dest)
    return str(dest),'Native Word ExportAsFixedFormat PDF; retained DOCX unchanged'
module.convert_to_pdf=word_pdf_adapter
if len(sys.argv)>4:
    selected_pages=sorted(set(map(int,sys.argv[4].split(','))))
    original_convert=module.convert_from_path
    def selected_convert(*args,**kwargs):
        result=[]
        for page in selected_pages:
            options=dict(kwargs)
            options.update(first_page=page,last_page=page,thread_count=1,output_file=f'selected{page}')
            for rendered in original_convert(*args,**options):
                stable=Path(rendered).parent/f'selected-{page}.png'
                os.replace(rendered,stable)
                result.append(str(stable))
        return result
    module.convert_from_path=selected_convert
sys.argv=['render_docx.py',str(input_path),'--output_dir',str(output_dir),'--dpi','140']
module.main()
